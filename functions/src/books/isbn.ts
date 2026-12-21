const ISBN10 = /^\d{9}[\dX]$/;
const ISBN13 = /^97[89]\d{10}$/;

function isbn10Valid(isbn: string): boolean {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = isbn[i]!;
    sum += (ch === 'X' ? 10 : Number(ch)) * (10 - i);
  }
  return sum % 11 === 0;
}

function isbn13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  }
  return (10 - (sum % 10)) % 10;
}

export function parseIsbn(raw: string): string | null {
  const s = raw.replace(/[\s-]/g, '').toUpperCase();

  if (ISBN10.test(s)) {
    if (!isbn10Valid(s)) return null;
    const body = `978${s.slice(0, 9)}`;
    return `${body}${isbn13CheckDigit(body)}`;
  }

  if (ISBN13.test(s)) {
    const body = s.slice(0, 12);
    return isbn13CheckDigit(body) === Number(s[12]) ? s : null;
  }

  return null;
}
