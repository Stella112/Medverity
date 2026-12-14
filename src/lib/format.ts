const fmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

export const date = (value: string | null | undefined) => (value ? fmt.format(new Date(value)) : 'unknown');
export const number = (value: number) => value.toLocaleString('en-GB');
export const title = (value: string) => value.charAt(0).toUpperCase() + value.slice(1).replaceAll('_', ' ');
