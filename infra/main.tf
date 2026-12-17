# Runs the update every night on AWS Lambda and sends an email if a day goes by without a good run.
# See "Nightly update" in the README for the steps.

terraform {
  required_version = ">= 1.10"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    archive = {
      source  = "hashicorp/archive"
      version = "~> 2.0"
    }
  }
}

variable "region" {
  type    = string
  default = "us-east-1"
}

variable "alert_email" {
  type        = string
  description = "Who to email when the update stops working. Put it in terraform.tfvars, which git ignores."
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { project = "afkpatches" }
  }
}

data "aws_caller_identity" "current" {}

locals {
  name = "afkpatches-nightly"
}

# The job

data "archive_file" "code" {
  type        = "zip"
  source_file = "${path.module}/build/index.js"
  output_path = "${path.module}/build/nightly.zip"
}

resource "aws_lambda_function" "nightly" {
  function_name    = local.name
  role             = aws_iam_role.job.arn
  runtime          = "nodejs26.x"
  architectures    = ["arm64"]
  handler          = "index.handler"
  filename         = data.archive_file.code.output_path
  source_code_hash = data.archive_file.code.output_base64sha256
  memory_size      = 512
  timeout          = 600
  depends_on       = [aws_iam_role_policy.job]
}

resource "aws_lambda_function_event_invoke_config" "nightly" {
  function_name          = aws_lambda_function.nightly.function_name
  maximum_retry_attempts = 1
}

resource "aws_cloudwatch_log_group" "nightly" {
  name              = "/aws/lambda/${local.name}"
  retention_in_days = 30
}

resource "aws_iam_role" "job" {
  name = local.name
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "lambda.amazonaws.com" }
    }]
  })
}

# The secrets are added by hand, so they never end up in Terraform's files.
resource "aws_iam_role_policy" "job" {
  name = "logs-and-secrets"
  role = aws_iam_role.job.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Effect   = "Allow"
        Action   = ["logs:CreateLogStream", "logs:PutLogEvents"]
        Resource = "${aws_cloudwatch_log_group.nightly.arn}:*"
      },
      {
        Effect = "Allow"
        Action = "ssm:GetParameters"
        Resource = [
          for name in ["database-url", "anthropic-api-key"] :
          "arn:aws:ssm:${var.region}:${data.aws_caller_identity.current.account_id}:parameter/afkpatches/${name}"
        ]
      },
    ]
  })
}

# The schedule

resource "aws_scheduler_schedule" "nightly" {
  name                = local.name
  schedule_expression = "cron(0 9 * * ? *)" # 9:00 UTC, which is 4 or 5 am in New York
  flexible_time_window {
    mode = "OFF"
  }
  target {
    arn      = aws_lambda_function.nightly.arn
    role_arn = aws_iam_role.schedule.arn
  }
}

resource "aws_iam_role" "schedule" {
  name = "${local.name}-schedule"
  assume_role_policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect    = "Allow"
      Action    = "sts:AssumeRole"
      Principal = { Service = "scheduler.amazonaws.com" }
    }]
  })
}

resource "aws_iam_role_policy" "schedule" {
  name = "start-the-job"
  role = aws_iam_role.schedule.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = "lambda:InvokeFunction"
      Resource = aws_lambda_function.nightly.arn
    }]
  })
}

# The alert. It watches for good runs, not errors, so it also notices if the job never starts.

resource "aws_cloudwatch_metric_alarm" "no_good_run" {
  alarm_name          = "${local.name}-no-good-run"
  alarm_description   = "The AFKPatches update hasn't finished without problems in 26 hours. The log group ${aws_cloudwatch_log_group.nightly.name} says why."
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  evaluation_periods  = 26
  treat_missing_data  = "breaching"
  alarm_actions       = [aws_sns_topic.alerts.arn]
  ok_actions          = [aws_sns_topic.alerts.arn]

  metric_query {
    id          = "good_runs"
    expression  = "FILL(runs, 0) - FILL(errors, 0)"
    label       = "Good runs"
    return_data = true
  }

  dynamic "metric_query" {
    for_each = { runs = "Invocations", errors = "Errors" }
    content {
      id = metric_query.key
      metric {
        namespace   = "AWS/Lambda"
        metric_name = metric_query.value
        dimensions  = { FunctionName = aws_lambda_function.nightly.function_name }
        period      = 3600
        stat        = "Sum"
      }
    }
  }
}

resource "aws_sns_topic" "alerts" {
  name = "${local.name}-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}
