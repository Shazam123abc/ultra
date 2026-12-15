import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* Reads ./.env when it is there, so a local run can keep keys out of the code.
   A real environment variable always wins. The file is in .gitignore. */

const file = path.join(path.dirname(fileURLToPath(import.meta.url)), ".env");

try {
	const text = fs.readFileSync(file, "utf8");
	for (const line of text.split(/\r?\n/)) {
		const match = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/.exec(line);
		if (!match) continue;
		let value = match[2].trim();
		if (
			(value.startsWith('"') && value.endsWith('"')) ||
			(value.startsWith("'") && value.endsWith("'"))
		) {
			value = value.slice(1, -1);
		}
		if (process.env[match[1]] === undefined) process.env[match[1]] = value;
	}
} catch {
	/* no .env file: use the real environment */
}
