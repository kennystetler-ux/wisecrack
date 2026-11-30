import { describe, expect, it } from "vitest";
import { parseCsv, readPromptCsv, toCsv } from "../shared/csv";

describe("CSV", () => {
  it("handles quotes, commas, doubled quotes and newlines in cells", () => {
    const rows = parseCsv('text,round\r\n"A pirate\'s ""favorite"", snack",1\n"two\nlines",2\n\n');
    expect(rows).toEqual([["text", "round"], ['A pirate\'s "favorite", snack', "1"], ["two\nlines", "2"]]);
  });

  it("round-trips through toCsv", () => {
    const data = [["text", "round"], ['Say "hi", then leave', "final"]];
    expect(parseCsv(toCsv(data))).toEqual(data);
  });

  it("reads prompts with friendly column names and values", () => {
    const { rows, error } = readPromptCsv([
      "Prompt,Round,Age tier,Keep?,Notes",
      "A bad name for a boat,Round 1,All ages,TRUE,ok",
      "A weird pizza topping,2,Older kids (10+),yes,",
      "Three things in a dragon's lair,Final,,,",
      "A rejected cereal mascot,both,all,no,",
    ].join("\n"));
    expect(error).toBeUndefined();
    expect(rows.map((r) => r.prompt)).toEqual([
      { text: "A bad name for a boat", round: "1", tier: "all", active: true },
      { text: "A weird pizza topping", round: "2", tier: "10+", active: true },
      { text: "Three things in a dragon's lair", round: "final", tier: "all", active: true },
      { text: "A rejected cereal mascot", round: "1", tier: "all", active: false },
    ]);
  });

  it("skips bad rows and says why, with the spreadsheet line number", () => {
    const { rows } = readPromptCsv(["text,round,tier", ",1,all", "Fine one,7,all", "Another,1,teens", "Fine one,2,all", "Dup,1,all", "dup,2,all"].join("\n"));
    expect(rows.map((r) => [r.line, r.skip ?? "ok"])).toEqual([
      [2, "No prompt text."],
      [3, 'Round "7" isn\'t 1, 2, 3 or final.'],
      [4, 'Tier "teens" isn\'t "all ages" or "10+".'],
      [5, "ok"],
      [6, "ok"],
      [7, "Same prompt as an earlier row."],
    ]);
  });

  it("counts any round label with the word final as the final", () => {
    const { rows } = readPromptCsv("prompt,round\nThree things in a sock drawer,Final (three answers)\nAnother,FINAL ROUND\nA third,3\nA fourth,Round 3");
    expect(rows.map((r) => r.prompt?.round)).toEqual(["final", "final", "final", "final"]);
  });

  it("needs a prompt column and a round column", () => {
    expect(readPromptCsv("question\nHi").error).toBeTruthy();
    expect(readPromptCsv("round,tier\n1,all").error).toMatch(/prompt column/);
    expect(readPromptCsv("prompt,tier\nHi,all").error).toMatch(/round column/);
  });
});
