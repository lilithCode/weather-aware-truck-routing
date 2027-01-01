export function duration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** Short form for tables, such as "8:05". */
export function hoursAndMinutes(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}:${String(minutes % 60).padStart(2, "0")}`;
}

export function miles(value: number): string {
  const rounded = value > 0 ? Math.max(Math.round(value), 1) : 0;
  return rounded.toLocaleString("en-US");
}

/** For example "Fri 8:05 PM", on the clock of the given place. */
export function clock(time: string | number, timeZone: string, withZone = false): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: withZone ? "short" : undefined,
  })
    .format(new Date(time))
    .replace(",", "");
}

/** The current time somewhere, in the format a datetime input needs. */
export function localInputTime(timeZone: string | undefined, offsetDays = 0): string {
  const time = Date.now() + offsetDays * 86_400_000;
  return new Intl.DateTimeFormat("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" })
    .format(time)
    .replace(" ", "T");
}

export function shortName(label: string): string {
  return label.split(",")[0] ?? label;
}
