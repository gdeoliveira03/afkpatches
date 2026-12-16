import assert from "node:assert/strict";
import { test } from "node:test";
import { bbcodeToHtml, bbcodeToText } from "../src/bbcode.ts";

test("turns Steam markup into HTML", () => {
  assert.equal(
    bbcodeToHtml("[h2]Fixes[/h2][list][*][b]Bow[/b] reload[/*][/list][url=\"https://a.test\"]more[/url]"),
    "<h2>Fixes</h2><ul><li><b>Bow</b> reload</li></ul>more");
  assert.equal(bbcodeToHtml("\\[ GAMEPLAY ] [FIXED] crash"), "[ GAMEPLAY ] [FIXED] crash");
  assert.equal(bbcodeToHtml('[img src="{X}/1.png"][/img]Hi'), '<span class="media">image</span> Hi');
  assert.equal(bbcodeToHtml("[previewyoutube=abc;full][/previewyoutube]Hi"), '<span class="media">video</span> Hi');
});

test("drops blank lines around blocks but keeps them in plain text", () => {
  assert.equal(bbcodeToHtml("[p]One[/p]\n\n[h2]Two[/h2]\nThree\n\nFour"), "<p>One</p><h2>Two</h2>Three\n\nFour");
});

test("a post can't add its own HTML", () => {
  const html = bbcodeToHtml('<img src=x onerror=alert(1)>[b onclick="x"]hi[/b][p]<script>x</script>[/p]');
  assert.equal(html, "&lt;img src=x onerror=alert(1)&gt;<b>hi</b><p>&lt;script&gt;x&lt;/script&gt;</p>");
});

test("plain text keeps the words and bullets, and drops markup and media", () => {
  const post = "[h2]Fixes[/h2][list][*][p]Nerfed the [b]AK[/b] &amp; <T>[/p][/*][*]Servers \\[EU][/list][img]x.png[/img][p]See [url=https://a.test]notes[/url][/p]";
  assert.equal(bbcodeToText(post), "Fixes\n- Nerfed the AK &amp; <T>\n- Servers [EU]\nSee notes");
});
