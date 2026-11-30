import type { Request } from 'express';
import type { EntityManager } from 'typeorm';

import { RefreshTokenService } from './refresh-token.service';
import { AuthRefreshTokenEntity } from '../entities/auth-refresh-token.entity';
import { AuthSessionEntity } from '../entities/auth-session.entity';

describe('RefreshTokenService', () => {
  let service: RefreshTokenService;

  const oldRefreshToken = 'r'.repeat(48);

  // Je prépare le repository des refresh tokens.
  const tokenRepository = {
    findOneBy: jest.fn((): Promise<unknown> => Promise.resolve(null)),

    findOne: jest.fn((): Promise<unknown> => Promise.resolve(null)),

    create: jest.fn(
      (data: Record<string, unknown>): Record<string, unknown> => data,
    ),

    save: jest.fn(
      (data: Record<string, unknown>): Promise<Record<string, unknown>> =>
        Promise.resolve(data),
    ),
  };

  // Je prépare le repository des sessions.
  const sessionRepository = {
    findOne: jest.fn((): Promise<unknown> => Promise.resolve(null)),

    save: jest.fn((data: unknown): Promise<unknown> => Promise.resolve(data)),
  };

  // Je prépare le gestionnaire des repositories.
  const manager = {
    getRepository: jest.fn((entity: unknown): unknown => {
      void entity;
      return undefined;
    }),
  };

  // Je simule les transactions de la base de données.
  const dataSource = {
    transaction: jest.fn(
      (
        callback: (transactionManager: EntityManager) => Promise<unknown>,
      ): Promise<unknown> => callback(manager as unknown as EntityManager),
    ),
  };

  // Je simule le service des jetons.
  const tokenCrypto = {
    fingerprint: jest.fn((value: string): string => `hash-${value}`),

    createOpaqueToken: jest.fn((): string => 'nouveau-refresh-token-test'),
  };

  // Je simule la vérification CSRF.
  const csrfService = {
    assertValid: jest.fn((): void => undefined),
  };

  // Je simule la révocation des sessions.
  const sessions = {
    revoke: jest.fn((): Promise<void> => Promise.resolve()),
  };

  // Je simule la configuration de l'application.
  const envService = {
    get: jest.fn((key: string): number | string => {
      if (key === 'AUTH_REFRESH_TOKEN_TTL_SECONDS') {
        return 604800;
      }

      return '';
    }),
  };

  // Je définis le nom du cookie refresh.
  const cookies = {
    names: {
      refresh: 'hoos-refresh',
    },
  };

  // Je simule le service des comptes.
  const accountService = {
    findByIdInTransaction: jest.fn((): Promise<unknown> =>
      Promise.resolve(null),
    ),

    canAuthenticate: jest.fn((): boolean => true),
  };

  // Je prépare une fonction qui simule l'en-tête CSRF.
  const headerMock = jest.fn((): string | undefined => 'csrf-test');

  let request: Request;

  beforeEach(() => {
    // Je réinitialise les fonctions simulées avant chaque test.
    jest.resetAllMocks();

    // Je prépare une requête avec un refresh token.
    headerMock.mockReturnValue('csrf-test');

    request = {
      cookies: {
        'hoos-refresh': oldRefreshToken,
      },
      header: headerMock,
    } as unknown as Request;

    // Je prépare une transaction fictive.
    manager.getRepository.mockImplementation((entity: unknown): unknown => {
      if (entity === AuthRefreshTokenEntity) {
        return tokenRepository;
      }

      if (entity === AuthSessionEntity) {
        return sessionRepository;
      }

      return undefined;
    });

    dataSource.transaction.mockImplementation(
      (
        callback: (transactionManager: EntityManager) => Promise<unknown>,
      ): Promise<unknown> => callback(manager as unknown as EntityManager),
    );

    // Je prépare le calcul des empreintes de jetons.
    tokenCrypto.fingerprint.mockImplementation(
      (value: string): string => `hash-${value}`,
    );

    tokenCrypto.createOpaqueToken.mockReturnValue('nouveau-refresh-token-test');

    // Je prépare un ancien jeton encore valide.
    tokenRepository.findOneBy.mockResolvedValue({
      id: 'token-1',
      sessionId: 'session-1',
    });

    tokenRepository.findOne.mockResolvedValue({
      id: 'token-1',
      sessionId: 'session-1',
      tokenHash: `hash-${oldRefreshToken}`,
      consumedAt: null,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 600000),
    });

    // Je prépare une session active.
    sessionRepository.findOne.mockResolvedValue({
      id: 'session-1',
      accountId: 'compte-1',
      accessVersion: 1,
      revokedAt: null,
      expiresAt: new Date(Date.now() + 3600000),
    });

    // Je simule la création d'un nouveau refresh token.
    tokenRepository.create.mockImplementation(
      (data: Record<string, unknown>): Record<string, unknown> => data,
    );

    // Je simule l'enregistrement du nouveau jeton.
    tokenRepository.save.mockImplementation(
      (data: Record<string, unknown>): Promise<Record<string, unknown>> =>
        Promise.resolve({
          ...data,
          id: typeof data.id === 'string' ? data.id : 'token-2',
        }),
    );

    // Je simule l'enregistrement de la session.
    sessionRepository.save.mockImplementation(
      (data: unknown): Promise<unknown> => Promise.resolve(data),
    );

    // Je prépare un compte actif.
    accountService.findByIdInTransaction.mockResolvedValue({
      id: 'compte-1',
      status: 'ACTIVE',
    });

    accountService.canAuthenticate.mockReturnValue(true);

    // Je configure la durée du refresh token.
    envService.get.mockImplementation((key: string): number | string => {
      if (key === 'AUTH_REFRESH_TOKEN_TTL_SECONDS') {
        return 604800;
      }

      return '';
    });

    // Je prépare la révocation des sessions.
    sessions.revoke.mockResolvedValue(undefined);

    // Je crée le service avec les dépendances fictives.
    service = new RefreshTokenService(
      dataSource as never,
      tokenCrypto as never,
      csrfService as never,
      sessions as never,
      envService as never,
      cookies as never,
      accountService as never,
    );
  });

  // Test 1 : je refuse un refresh token absent.
  it('refuse un refresh token absent', async () => {
    request.cookies = {};

    await expect(service.rotate(request)).rejects.toThrow();

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  // Test 2 : je refuse une requête sans protection CSRF.
  it('refuse une requête sans CSRF', async () => {
    headerMock.mockReturnValue(undefined);

    await expect(service.rotate(request)).rejects.toThrow();

    expect(dataSource.transaction).not.toHaveBeenCalled();
  });

  // Test 3 : je refuse un jeton qui n'existe pas en base.
  it('refuse un refresh token inconnu', async () => {
    tokenRepository.findOneBy.mockResolvedValue(null);

    await expect(service.rotate(request)).rejects.toThrow();

    expect(tokenRepository.save).not.toHaveBeenCalled();
  });

  // Test 4 : je renouvelle correctement le jeton.
  it('renouvelle un refresh token valide', async () => {
    const result = await service.rotate(request);

    // Je vérifie les informations de la session renouvelée.
    expect(result.accountId).toBe('compte-1');
    expect(result.sessionId).toBe('session-1');
    expect(result.accessVersion).toBe(2);

    // Je vérifie que le nouveau refresh token est retourné.
    expect(result.refreshToken).toBe('nouveau-refresh-token-test');

    // Je vérifie que la protection CSRF est contrôlée.
    expect(csrfService.assertValid).toHaveBeenCalled();

    // Je vérifie la création du nouveau jeton.
    expect(tokenRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'session-1',
        parentId: 'token-1',
        consumedAt: null,
      }),
    );

    // Je vérifie l'enregistrement des jetons.
    expect(tokenRepository.save).toHaveBeenCalledTimes(2);

    // Je vérifie la mise à jour de la session.
    expect(sessionRepository.save).toHaveBeenCalled();
  });

  // Test 5 : je refuse une session expirée.
  it('refuse une session expirée', async () => {
    sessionRepository.findOne.mockResolvedValue({
      id: 'session-1',
      accountId: 'compte-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() - 60000),
    });

    await expect(service.rotate(request)).rejects.toThrow();

    // Je vérifie qu'aucun nouveau jeton n'est enregistré.
    expect(tokenRepository.save).not.toHaveBeenCalled();
  });

  // Test 6 : je détecte la réutilisation d'un ancien jeton.
  it('révoque la session si un jeton est réutilisé', async () => {
    tokenRepository.findOne.mockResolvedValue({
      id: 'token-1',
      sessionId: 'session-1',
      tokenHash: `hash-${oldRefreshToken}`,
      consumedAt: new Date(),
      revokedAt: null,
      expiresAt: new Date(Date.now() + 600000),
    });

    // Je vérifie que le jeton réutilisé est refusé.
    await expect(service.rotate(request)).rejects.toThrow();

    // Je vérifie que la session est révoquée.
    expect(sessions.revoke).toHaveBeenCalledWith(
      manager,
      'session-1',
      'refresh-reuse',
    );

    // Je vérifie qu'aucun nouveau jeton n'est créé.
    expect(tokenRepository.create).not.toHaveBeenCalled();
  });
});
