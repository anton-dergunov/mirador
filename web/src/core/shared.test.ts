import { expect, it } from "vitest";
import { read, samePage } from "./shared";

it("takes the link and the name apart, however they are shared", () => {
  expect(read("Reed Castle | Visit", "https://example.org/reed")).toEqual({ text: "Reed Castle | Visit", link: "https://example.org/reed" });      // a browser: title and address
  expect(read(null, "https://www.instagram.com/reel/abc/?igsh=xyz", "")).toEqual({ text: "", link: "https://www.instagram.com/reel/abc/?igsh=xyz" });
  expect(read("", "Reed Castle\nQuay Road 3\nhttps://maps.app.goo.gl/abc")).toEqual({ text: "Reed Castle", link: "https://maps.app.goo.gl/abc" });
  expect(read("Look at this (https://example.org/a).")).toEqual({ text: "Look at this", link: "https://example.org/a" });
  expect(read("www.example.org/a")).toEqual({ text: "", link: "https://www.example.org/a" });
  expect(read(`${"A long caption ".repeat(9)} https://example.org/a`)).toEqual({ text: "", link: "https://example.org/a" });
});
it("leaves a text without a link, and a link with a position, as they are", () => {
  expect(read("Reed Castle", undefined)).toEqual({ text: "Reed Castle" }); expect(read()).toEqual({ text: "" });
  const map = "https://www.google.com/maps/place/X/@1,2,17z/data=!3d60.15!4d5.25"; expect(read("X", map)).toEqual({ text: map });
});
it("knows the same page again", () => {
  expect(samePage("https://www.instagram.com/reel/abc/?igsh=xyz", "https://instagram.com/reel/abc")).toBe(true); expect(samePage("https://a.org/x?id=1", "https://a.org/x?id=2")).toBe(false); expect(samePage("https://a.org/x?utm_source=b&id=1#top", "https://a.org/x?id=1")).toBe(true);
});
