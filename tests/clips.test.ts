import { describe, expect, it } from "vitest";
import { fillPrompt, promptClip, spoken } from "../shared/prompts";

describe("prompt recordings", () => {
  it("says blanks and players' names in words a recording can use", () => {
    expect(spoken("<BLANK> clubs are  the new book clubs")).toBe("Blank clubs are the new book clubs");
    expect(spoken("The sign says “<BLANK>”!")).toBe("The sign says “blank”!");
    expect(spoken('Your boss says: "I quit"')).toBe('Your boss says: "I quit"');
    expect(spoken("<ANYPLAYER>’s trophy case is full of ____.")).toBe("You-know-who’s trophy case is full of blank.");
  });

  it("names a clip by its words, however the blank is written", () => {
    expect(promptClip("Too much <BLANK>")).toBe(promptClip("Too much ___"));
    expect(promptClip("Too much <BLANK>")).not.toBe(promptClip("Too little <BLANK>"));
  });

  it("finds the clip from the prompt on screen when no name is in it (rooms from before clips)", () => {
    const text = "The worst <blank> to find in < BLANK >";
    expect(promptClip(fillPrompt(text, ["Ana"]))).toBe(promptClip(text));
  });
});
