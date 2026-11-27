import { expect, it } from "vitest";
import { filterSubscriptionListing } from "./subscription-listing-filter";
const client = { name: "Goldtek", responsibleName: "Renan", city: "Goiânia", state: "GO" };
const today = {
  from: Date.parse("2026-11-17T00:00:00Z"),
  to: Date.parse("2026-11-17T23:59:59Z"),
  status: "",
  city: "",
  uf: "",
  query: "",
};
const row = {
  id: "today-future",
  createdAt: "2026-11-17T12:00:00Z",
  startsAt: "2026-12-01T12:00:00Z",
  status: "DRAFT",
  plan: { name: "Pro" },
};
const filter = (rows: (typeof row)[], overrides = {}) =>
  filterSubscriptionListing(
    rows,
    { ...today, ...overrides },
    () => client,
    (status) => status,
  );
it("shows registrations made today with future contract start, without changing contractual dates", () => {
  const result = filter([row]);
  expect(result).toEqual([row]);
  expect(result[0]).toBe(row);
  expect(row.startsAt).toBe("2026-12-01T12:00:00Z");
});
it("excludes registrations outside the period even when their contract starts today", () => {
  expect(
    filter([{ ...row, createdAt: "2026-11-16T12:00:00Z", startsAt: "2026-11-17T12:00:00Z" }]),
  ).toEqual([]);
});
it("combines status, city, state and accent insensitive search", () => {
  expect(
    filter([row], { status: "DRAFT", city: "Goiânia", uf: "GO", query: "renan pro" }),
  ).toHaveLength(1);
  expect(filter([row], { status: "ACTIVE" })).toEqual([]);
  expect(filter([row], { city: "Brasília" })).toEqual([]);
  expect(filter([row], { uf: "DF" })).toEqual([]);
});
it("falls back to legacy contractual dates only when creation is absent", () => {
  expect(
    filter([
      { ...row, createdAt: undefined, startsAt: "2026-11-17T12:00:00Z" } as unknown as typeof row,
    ]),
  ).toHaveLength(1);
});
it("all period preserves all records while keeping the remaining filters", () => {
  expect(
    filter([row, { ...row, id: "old", createdAt: "2025-01-01T12:00:00Z" }], { from: 0, to: 0 }),
  ).toHaveLength(2);
});
