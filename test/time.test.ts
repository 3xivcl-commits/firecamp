import { expect, test } from "vitest";
import { fromInput, isWeekend, toInput } from "../src/web/time.ts";

test("heure de Paris, été comme hiver", () => {
  expect(fromInput("2026-07-14T20:00")).toBe(Date.UTC(2026, 6, 14, 18));
  expect(fromInput("2026-12-31T20:00")).toBe(Date.UTC(2026, 11, 31, 19));
  expect(fromInput("2026-03-29T03:30")).toBe(Date.UTC(2026, 2, 29, 1, 30)); // juste après le passage à l'heure d'été
  expect(fromInput("2026-10-25T04:00")).toBe(Date.UTC(2026, 9, 25, 3));
  expect(toInput(Date.UTC(2026, 6, 14, 18))).toBe("2026-07-14T20:00");
});

test("week-end", () => {
  const wed = Date.UTC(2026, 11, 30, 11), sat = Date.UTC(2027, 0, 2, 11), sun = Date.UTC(2027, 0, 3, 11);
  expect([sat, sun].map((d) => isWeekend(d, wed))).toEqual([true, true]);
  expect(isWeekend(sat, sat) && isWeekend(sun, sun)).toBe(true);
  expect(isWeekend(Date.UTC(2027, 0, 9, 11), wed)).toBe(false);
  expect(isWeekend(Date.UTC(2027, 0, 4, 11), wed)).toBe(false);
});
