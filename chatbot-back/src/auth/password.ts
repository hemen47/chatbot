import bcrypt from 'bcryptjs';

export const BCRYPT_ROUNDS = 10;

/**
 * A valid hash of a random string. Compared against when the email is
 * unknown, so "no such user" and "wrong password" take the same time.
 */
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', BCRYPT_ROUNDS);

export async function verifyPassword(password: string, hash: string | undefined): Promise<boolean> {
  const ok = await bcrypt.compare(password, hash ?? DUMMY_HASH);
  return ok && hash !== undefined;
}
