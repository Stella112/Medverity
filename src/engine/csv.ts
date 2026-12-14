// Temperature logger CSV is parsed by code, never by a model.
export interface LoggerReading {
  timestamp: string;
  temp_c: number;
}

export function parseLoggerCsv(text: string): { readings: LoggerReading[]; rejected: number } {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const readings: LoggerReading[] = [];
  let rejected = 0;
  lines.forEach((line, i) => {
    const [time, temp] = line.split(/[,;]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    const match = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2})(?::\d{2})?Z?$/.exec(time ?? '');
    const value = Number(temp);
    if (match && temp !== '' && Number.isFinite(value) && value > -90 && value < 90) {
      readings.push({ timestamp: `${match[1]}T${match[2]}`, temp_c: value });
    } else if (i > 0) {
      rejected += 1; // the first line may be a header
    }
  });
  return { readings, rejected };
}
