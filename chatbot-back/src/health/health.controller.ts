import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { sql } from '../database/sql.js';

@Controller('health')
export class HealthController {
  constructor(private readonly db: DataSource) {}

  /** Liveness + DB check. The AI service is deliberately not checked: the
   *  backend stays healthy (and accepts messages) while the AI is down. */
  @Get()
  async check(): Promise<{ status: 'ok'; db: 'up' }> {
    try {
      await sql(this.db, 'SELECT 1');
    } catch {
      throw new ServiceUnavailableException('Database unavailable');
    }
    return { status: 'ok', db: 'up' };
  }
}
