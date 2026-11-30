import type { Server } from 'node:http';

import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';

import { configureApplication } from '@common/api/configure-application';
import { AppModule } from '@root/app.module';

// Je teste l'application complète,
// comme le ferait un véritable client HTTP.
describe('Health (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    // Je prépare une vraie application NestJS.
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule.register()],
    }).compile();

    app = moduleFixture.createNestApplication();

    // J'applique la même configuration que mon application.
    await configureApplication(app);

    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  // Je vérifie que l'API répond correctement.
  it('GET /api/health/live renvoie 200 et { status: ok }', async () => {
    const httpServer = app.getHttpServer() as Server;

    await request(httpServer).get('/api/health/live').expect(200).expect({
      status: 'ok',
    });
  });
});
