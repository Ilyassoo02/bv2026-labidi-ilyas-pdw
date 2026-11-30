import type { Server } from 'node:http';

import type { INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';

import { configureApplication } from '@common/api/configure-application';
import { AppModule } from '@root/app.module';

// Je teste la route temporaire de validation
// avec une vraie application Nest.
describe('TestValidation (e2e)', () => {
  let app: INestApplication;

  beforeEach(async () => {
    // Je crée le module de test avec toute l'application,
    // comme dans les autres tests E2E.
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule.register()],
    }).compile();

    app = moduleFixture.createNestApplication();

    // J'applique la même configuration globale que dans main.ts.
    // Je conserve le préfixe, les pipes, les filtres
    // et les intercepteurs.
    await configureApplication(app);

    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  // Test 1 : je vérifie qu'un corps valide est accepté.
  it('POST /api/test-validation avec un corps valide renvoie 201 et enveloppe les données', async () => {
    // Je récupère le serveur HTTP avec son type.
    const httpServer = app.getHttpServer() as Server;

    // J'envoie une requête valide.
    const response = await request(httpServer)
      .post('/api/test-validation')
      .send({
        name: 'Ilyas',
        age: 25,
        role: 'USER',
      })
      .expect(201);

    // Je récupère la réponse sans utiliser le type any.
    const body: unknown = response.body;

    // Je vérifie que la réponse suit le format commun
    // et contient les bonnes informations.
    expect(body).toMatchObject({
      result: true,
      data: {
        name: 'Ilyas',
        age: 25,
        role: 'USER',
      },
    });
  });

  // Test 2 : je vérifie qu'un corps invalide est refusé.
  it('POST /api/test-validation avec un corps invalide renvoie 422 et les erreurs de validation', async () => {
    // Je récupère le serveur HTTP avec son type.
    const httpServer = app.getHttpServer() as Server;

    // J'envoie volontairement des informations incorrectes.
    const response = await request(httpServer)
      .post('/api/test-validation')
      .send({
        name: '',
        age: 200,
        role: 'INCONNU',
        champInconnu: 'x',
      })
      .expect(422);

    // Je récupère la réponse sans utiliser le type any.
    const body: unknown = response.body;

    // Je vérifie que la validation a refusé la requête.
    expect(body).toMatchObject({
      result: false,
      code: 'api.common.validation-error',
    });

    // Je vérifie que la réponse contient
    // bien un tableau d'erreurs de validation.
    if (
      typeof body !== 'object' ||
      body === null ||
      !('validationErrors' in body) ||
      !Array.isArray(body.validationErrors)
    ) {
      throw new Error(
        'La réponse ne contient pas de tableau d erreurs de validation',
      );
    }

    // Je vérifie qu'au moins une erreur a été détectée.
    expect(body.validationErrors.length).toBeGreaterThan(0);
  });
});
