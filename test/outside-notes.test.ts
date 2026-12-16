import assert from "node:assert/strict";
import { test } from "node:test";
import { findOutsideNotes } from "../src/outside-notes.ts";

const cases: [string, string, string | null][] = [
  ["a 'here' link after 'patch notes'", 'You can check out the patch notes [url="https://www.dota2.com/patches/7.42"]here[/url].', "https://www.dota2.com/patches/7.42"],
  ["a link that says patch notes", "[url=https://a.test/n][b]April 14 Patch Notes[/b][/url]", "https://a.test/n"],
  ["the full notes over another patch's", "Catch up on the [url=https://a.test/old]latest patch notes[/url]. [url=https://a.test/full]Read the FULL Patch Notes here[/url]", "https://a.test/full"],
  ["notes that are on Steam", "Patch notes [url=https://store.steampowered.com/news/1]here[/url]", null],
  ["a 'here' link about something else", "Those are the patch notes. Buy the soundtrack [url=https://a.test/shop]here[/url]", null],
  ["a link that isn't a web page", "Patch notes [url=javascript:alert(1)]here[/url]", null],
  ["no links", "Patch notes are on our site", null],
];
for (const [name, contents, expected] of cases) {
  test(`outside notes: ${name}`, () => assert.equal(findOutsideNotes(contents), expected));
}
