import { describe, expect, it } from "vitest";
import { uploadProblem } from "@/lib/upload-policy";

describe("upload policy (D4)", () => {
  it("accepts media, PDF and survey formats regardless of case and folders", () => {
    for (const name of ["photo.JPG", "studio/case/1-site.webp", "flight.mp4", "report.pdf", "plan.dwg", "scan.e57", "cloud.LAZ", "ortho.tif", "area.kmz", "bundle.zip"]) {
      expect(uploadProblem(name)).toBe("");
    }
  });

  it("refuses HTML, SVG, scripts and files without an extension", () => {
    for (const name of ["page.html", "logo.svg", "run.js", "tool.exe", "README", ".env"]) {
      expect(uploadProblem(name)).not.toBe("");
    }
  });
});
