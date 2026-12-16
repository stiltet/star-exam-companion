// The words and the argument rules of `pnpm exam:migrate`, apart from the script so a test can read them.

export type MigrateArgs = { licence: string | undefined; exams: string[] }

// `--licence=<text>` names the licence written on every source of the exams upgraded now, and it takes the exam ids it applies to: a licence is
// a publication claim, so one command never stamps the same claim on every exam it finds. The text follows an equals sign, never a space, and the
// flag comes last, after the exam ids: a licence with spaces that was not quoted reaches the program as the flag plus loose words, and any word
// after the flag is refused, so a word of the licence is never taken for an exam id, even when an exam of that name exists (quote the text).
// Any other flag is refused, so a misspelt one is never taken for an exam or silently dropped.
export function parseMigrateArgs(args: string[]): MigrateArgs {
  let licence: string | undefined
  const exams: string[] = []
  for (const arg of args) {
    if (licence !== undefined && !arg.startsWith("--")) {
      throw new Error(`"${arg}" follows --licence. Give the licence last, after the exam ids, and quote its text if it has spaces: pnpm exam:migrate <exam> ... --licence="<text>".`)
    }
    if (arg === "--licence") throw new Error("Write the licence after an equals sign, --licence=<text>, and quote it if it has spaces.")
    if (arg.startsWith("--licence=")) {
      const text = arg.slice("--licence=".length).trim()
      if (text === "" || text.startsWith("--")) throw new Error("--licence needs the licence text: --licence=<text>.")
      if (licence !== undefined) throw new Error("--licence is given once: one command writes one licence.")
      licence = text
    } else if (arg.startsWith("--")) {
      throw new Error(`${arg} is not an option of exam:migrate. The options are the ids of the exams to upgrade, then --licence=<text>.`)
    } else {
      exams.push(arg)
    }
  }
  if (licence !== undefined && exams.length === 0) throw new Error("--licence needs the ids of the exams it applies to: pnpm exam:migrate <exam> ... --licence=<text>")
  return { licence, exams }
}

// What the command prints. The licence hint appears only when an exam was upgraded now without one, and says only what can still be done:
// an exam already in format 2 is left as it is, so this command can no longer write a licence on it.
export function migrateReport(done: { id: string; migrated: boolean }[], licence: string | undefined): string[] {
  if (done.length === 0) return ["No exam is in format 1."]
  const lines = done.map(({ id, migrated }) => (migrated ? `${id}: upgraded to format 2` : `${id}: already format 2`))
  const upgraded = done.filter((entry) => entry.migrated)
  if (upgraded.length > 0 && licence === undefined) {
    lines.push(
      "The sources of an upgraded exam have no licence. A public exam needs one on every source before pnpm exam:check passes: add it to the exam's sources.json, " +
        "or keep the exam private with pnpm exam:move <exam> --private.",
    )
  }
  return lines
}
