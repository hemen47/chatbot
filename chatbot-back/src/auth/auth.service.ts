import { Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';
import { sqlOne } from '../database/sql.js';
import type { LoginDto } from './dto/login.dto.js';
import { verifyPassword } from './password.js';

export interface JwtPayload {
  sub: string;
  email: string;
}

export interface LoginResult {
  accessToken: string;
  user: { id: string; email: string };
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly db: DataSource,
    private readonly jwt: JwtService,
  ) {}

  async login(dto: LoginDto): Promise<LoginResult> {
    const email = dto.email.trim().toLowerCase();
    const user = await sqlOne<{ id: string; email: string; passwordHash: string }>(
      this.db,
      `SELECT id, email, password_hash AS "passwordHash" FROM users WHERE email = $1`,
      [email],
    );
    // Always run bcrypt, so unknown email and wrong password take the same
    // time and return the same error.
    const valid = await verifyPassword(dto.password, user?.passwordHash);
    if (!user || !valid) {
      this.logger.warn({ msg: 'login failed', email });
      throw new UnauthorizedException('Invalid email or password');
    }
    const payload: JwtPayload = { sub: user.id, email: user.email };
    return {
      accessToken: await this.jwt.signAsync(payload),
      user: { id: user.id, email: user.email },
    };
  }
}
