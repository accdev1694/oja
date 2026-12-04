import { readFileSync, readdirSync } from "fs";
import { join } from "path";

const ROOT = join(__dirname, "..");
const SOURCE = ["app", "components", "lib", "hooks", "convex", "contexts"];

function folders(dir: string): string[] {
  let entries;
  try {
    entries = readdirSync(join(ROOT, dir), { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory())
    .flatMap((entry) => [`${dir}/${entry.name}`, ...folders(`${dir}/${entry.name}`)]);
}

// A "name/" rule matches a folder of that name at any depth, so app code silently misses the EAS upload
it("keeps every source folder in the EAS build upload", () => {
  const anyDepth = readFileSync(join(ROOT, ".easignore"), "utf8")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.endsWith("/") && !line.startsWith("#") && !line.slice(0, -1).includes("/"))
    .map((line) => line.slice(0, -1));
  const dropped = SOURCE.flatMap(folders).filter((folder) => anyDepth.includes(folder.split("/").pop() as string));
  expect(dropped).toEqual([]);
});
