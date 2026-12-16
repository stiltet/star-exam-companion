// A small command line reader for the exam scripts: `--name value` options, `--name` switches and plain words, nothing else. An
// option the script does not know is refused by name, so a typo is never ignored.
export type FlagSpec = { values: readonly string[]; switches: readonly string[] }
export type Flags = { words: string[]; values: Record<string, string>; switches: Set<string> }

export function parseFlags(args: readonly string[], spec: FlagSpec): Flags {
  const flags: Flags = { words: [], values: {}, switches: new Set() }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] as string
    if (!arg.startsWith("--")) {
      flags.words.push(arg)
      continue
    }
    const name = arg.slice(2)
    if (spec.switches.includes(name)) {
      flags.switches.add(name)
    } else if (spec.values.includes(name)) {
      const value = args[index + 1]
      if (value === undefined || value.startsWith("--")) throw new Error(`--${name} needs a value.`)
      if (name in flags.values) throw new Error(`--${name} is given twice.`)
      flags.values[name] = value
      index += 1
    } else {
      throw new Error(`Unknown option --${name}.`)
    }
  }
  return flags
}
