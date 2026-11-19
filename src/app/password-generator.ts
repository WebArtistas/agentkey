const LOWER = 'abcdefghijkmnopqrstuvwxyz';
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';
const SYMBOLS = '-_.~!@#%^*+=';
const ALPHABET = LOWER + UPPER + DIGITS + SYMBOLS;
const CLASSES = [LOWER, UPPER, DIGITS, SYMBOLS];

/**
 * Random password from the Web Crypto CSPRNG. Rejection sampling keeps every
 * character equally likely; look-alike characters (l, I, O, 0, 1) are excluded.
 * Retries until each character class appears, for sites that require them.
 */
export function generatePassword(length = 24): string {
  const limit = 256 - (256 % ALPHABET.length);
  for (;;) {
    let password = '';
    while (password.length < length) {
      for (const byte of crypto.getRandomValues(new Uint8Array(length * 2))) {
        if (byte < limit && password.length < length) password += ALPHABET[byte % ALPHABET.length];
      }
    }
    if (CLASSES.every((chars) => [...password].some((char) => chars.includes(char))))
      return password;
  }
}
