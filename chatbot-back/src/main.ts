import { ConsoleLogger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/all-exceptions.filter.js';
import { APP_CONFIG, type AppConfig, loadDotEnv } from './config/config.js';

async function bootstrap(): Promise<void> {
  loadDotEnv();
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const config = app.get<AppConfig>(APP_CONFIG);

  // JSON logs in Docker; readable logs locally. Context fields (jobId,
  // conversationId, messageId) are logged as objects in both modes.
  app.useLogger(new ConsoleLogger({ json: config.LOG_JSON, colors: !config.LOG_JSON }));
  app.enableCors({ origin: config.CORS_ORIGIN.split(',').map((o) => o.trim()) });
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
  );
  app.useGlobalFilters(new AllExceptionsFilter());
  // Runs onApplicationShutdown on SIGTERM, so the worker can drain.
  app.enableShutdownHooks();

  await app.listen(config.PORT, '0.0.0.0');
}
await bootstrap();
