import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { unzipSync } from "fflate";
import { SoftBankProfile } from "./contracts";

test("only SoftBank 3GB data lines offer the verified CHAP profile", () => {
  const render = changes => renderToStaticMarkup(<SoftBankProfile contract={{kind:"line", carrier:"ソフトバンク", plan:"データ通信専用3GBプラン", ...changes}} />);
  expect(render({})).toContain("softbank-chap.mobileconfig");
  expect(render({carrier:"SoftBank"})).toContain("softbank-chap.zip");
  for (const c of [{kind:"device"}, {carrier:"LINEMO"}, {plan:"データ通信専用50GB"}]) expect(render(c)).toBe("");
  const raw = readFileSync("public/softbank-chap.mobileconfig");
  expect(createHash("sha256").update(raw).digest("hex")).toBe("8f121fbaa918abc5211bd63584abe16dd65f30ae4a78b85bb69ca91872a408b9");
  expect(raw.equals(unzipSync(readFileSync("public/softbank-chap.zip"))["apn-profile.mobileconfig"])).toBe(true);
});
