/**
 * The arguments of a hand-run gate: `--key=value`, or a bare `--key` for a
 * switch, whose value is `true`.
 *
 * AN ARGUMENT THE GATE DOES NOT KNOW STOPS IT. An address without its `--url=`
 * used to be passed over in silence, and the gate then tested whatever ran on
 * its default port: another build, and a failure that was none.
 *
 * @param {readonly string[]} known The keys this gate reads.
 * @param {readonly string[]} argv
 * @returns {Map<string, string | true>}
 */
export function gateArgs(known, argv = process.argv.slice(2)) {
  return new Map(
    argv.map((arg) => {
      const [, key, value] = /^--([^=]+)(?:=(.*))?$/s.exec(arg) ?? [];
      if (!known.includes(key))
        throw new Error(
          `Unknown argument "${arg}". This gate takes ` +
            `${known.map((name) => `--${name}`).join(", ")}.`,
        );
      return [key, value ?? true];
    }),
  );
}
