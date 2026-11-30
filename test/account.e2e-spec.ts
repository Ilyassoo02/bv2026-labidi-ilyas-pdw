import type { Server } from 'node:http';

import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';

import { configureApplication } from '@common/api/configure-application';
import { AppModule } from '@root/app.module';

// Je teste que les routes Account sont protégées.
describe('Account (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    // Je prépare une vraie application NestJS pour mes tests.
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule.register()],
    }).compile();

    app = moduleFixture.createNestApplication();

    // J'applique la configuration globale de mon API.
    await configureApplication(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  // Je vérifie qu'on ne peut pas créer de compte sans connexion.
  it('refuse POST /api/account sans authentification', async () => {
    const httpServer = app.getHttpServer() as Server;

    const response = await request(httpServer).post('/api/account').expect(401);

    const body: unknown = response.body;

    expect(body).toMatchObject({
      code: 'api.auth.unauthorized',
      result: false,
    });
  });

  // Je vérifie qu'on ne peut pas consulter un compte sans connexion.
  it('refuse GET /api/account/:id sans authentification', async () => {
    const httpServer = app.getHttpServer() as Server;

    const response = await request(httpServer)
      .get('/api/account/01ARZ3NDEKTSV4RRFFQ69G5FAV')
      .expect(401);

    const body: unknown = response.body;

    expect(body).toMatchObject({
      code: 'api.auth.unauthorized',
      result: false,
    });
  });

  // Je vérifie que la sécurité passe avant la validation de l'ULID.
  it('refuse un identifiant incorrect sans authentification', async () => {
    const httpServer = app.getHttpServer() as Server;

    const response = await request(httpServer)
      .get('/api/account/pas-un-ulid')
      .expect(401);

    const body: unknown = response.body;

    expect(body).toMatchObject({
      code: 'api.auth.unauthorized',
      result: false,
    });
  });

  // Je vérifie que les informations personnelles sont protégées.
  it('refuse GET /api/account/me sans authentification', async () => {
    const httpServer = app.getHttpServer() as Server;

    const response = await request(httpServer)
      .get('/api/account/me')
      .expect(401);

    const body: unknown = response.body;

    expect(body).toMatchObject({
      code: 'api.auth.unauthorized',
      result: false,
    });
  });
});
