import type { EntityManager } from 'typeorm';

import { AuthSessionService } from './auth-session.service';
import { AuthSessionEntity } from '../entities/auth-session.entity';
import { AuthRefreshTokenEntity } from '../entities/auth-refresh-token.entity';

describe('AuthSessionService', () => {
  let service: AuthSessionService;

  // Je prépare une fausse requête SQL.
  const queryBuilder = {
    update: jest.fn().mockReturnThis(),
    set: jest.fn().mockReturnThis(),
    where: jest.fn().mockReturnThis(),
    andWhere: jest.fn().mockReturnThis(),
    execute: jest.fn(() => Promise.resolve({ affected: 1 })),
  };

  // Je prépare le repository des sessions.
  const sessionRepository = {
    create: jest.fn((data: Record<string, unknown>) => ({
      id: 'session-1',
      ...data,
    })),

    save: jest.fn((data: unknown) => Promise.resolve(data)),

    findOneBy: jest.fn((criteria: unknown): Promise<unknown> => {
      void criteria;
      return Promise.resolve(null);
    }),

    findBy: jest.fn((criteria: unknown): Promise<unknown[]> => {
      void criteria;
      return Promise.resolve([]);
    }),

    update: jest.fn((id: string, data: Record<string, unknown>) => {
      void id;
      void data;
      return Promise.resolve({ affected: 1 });
    }),
  };

  // Je prépare le repository des refresh tokens.
  const refreshRepository = {
    create: jest.fn((data: Record<string, unknown>) => data),

    save: jest.fn((data: unknown) => Promise.resolve(data)),

    createQueryBuilder: jest.fn(() => queryBuilder),
  };

  // Je simule le gestionnaire des repositories.
  const manager = {
    getRepository: jest.fn((entity: unknown): unknown => {
      if (entity === AuthSessionEntity) {
        return sessionRepository;
      }

      if (entity === AuthRefreshTokenEntity) {
        return refreshRepository;
      }

      return undefined;
    }),
  };

  // Je simule la création et le hachage des jetons.
  const tokenCrypto = {
    createOpaqueToken: jest.fn(() => 'token-test'),

    fingerprint: jest.fn((value: string): string => `hash-${value}`),
  };

  // Je simule le service des comptes.
  const accountService = {
    findById: jest.fn(() =>
      Promise.resolve({
        id: 'compte-1',
        status: 'ACTIVE',
      }),
    ),

    canAuthenticate: jest.fn(() => true),
  };

  // Je simule la configuration de l'application.
  const envService = {
    get: jest.fn((key: string): string | number => {
      if (key === 'AUTH_SESSION_ABSOLUTE_TTL_SECONDS') {
        return 2592000;
      }

      if (key === 'AUTH_REFRESH_TOKEN_TTL_SECONDS') {
        return 604800;
      }

      return '';
    }),
  };

  // Je simule une transaction PostgreSQL.
  const dataSource = {
    transaction: jest.fn(
      (
        callback: (transactionManager: EntityManager) => Promise<unknown>,
      ): Promise<unknown> => callback(manager as unknown as EntityManager),
    ),
  };

  beforeEach(() => {
    // Je réinitialise les appels des fonctions simulées.
    jest.clearAllMocks();

    // Je configure les repositories fictifs.
    sessionRepository.create.mockImplementation(
      (data: Record<string, unknown>) => ({
        id: 'session-1',
        ...data,
      }),
    );

    sessionRepository.save.mockImplementation((data: unknown) =>
      Promise.resolve(data),
    );

    sessionRepository.update.mockResolvedValue({
      affected: 1,
    });

    sessionRepository.findOneBy.mockResolvedValue(null);
    sessionRepository.findBy.mockResolvedValue([]);

    refreshRepository.create.mockImplementation(
      (data: Record<string, unknown>) => data,
    );

    refreshRepository.save.mockImplementation((data: unknown) =>
      Promise.resolve(data),
    );

    refreshRepository.createQueryBuilder.mockReturnValue(queryBuilder);

    queryBuilder.update.mockReturnThis();
    queryBuilder.set.mockReturnThis();
    queryBuilder.where.mockReturnThis();
    queryBuilder.andWhere.mockReturnThis();

    queryBuilder.execute.mockResolvedValue({
      affected: 1,
    });

    // Je prépare les deux jetons générés lors de la connexion.
    tokenCrypto.createOpaqueToken
      .mockReturnValueOnce('csrf-token-test')
      .mockReturnValueOnce('refresh-token-test');

    tokenCrypto.fingerprint.mockImplementation(
      (value: string): string => `hash-${value}`,
    );

    // Je prépare un compte actif.
    accountService.findById.mockResolvedValue({
      id: 'compte-1',
      status: 'ACTIVE',
    });

    accountService.canAuthenticate.mockReturnValue(true);

    // Je configure les durées de validité.
    envService.get.mockImplementation((key: string): string | number => {
      if (key === 'AUTH_SESSION_ABSOLUTE_TTL_SECONDS') {
        return 2592000;
      }

      if (key === 'AUTH_REFRESH_TOKEN_TTL_SECONDS') {
        return 604800;
      }

      return '';
    });

    dataSource.transaction.mockImplementation(
      (
        callback: (transactionManager: EntityManager) => Promise<unknown>,
      ): Promise<unknown> => callback(manager as unknown as EntityManager),
    );

    // Je crée mon service avec les dépendances fictives.
    service = new AuthSessionService(
      sessionRepository as never,
      tokenCrypto as never,
      accountService as never,
      envService as never,
      dataSource as never,
    );
  });

  // Test 1 : je vérifie la création d'une session.
  it('crée une session et un refresh token', async () => {
    const result = await service.createSession(
      manager as unknown as EntityManager,
      'compte-1',
    );

    expect(result.session.accountId).toBe('compte-1');
    expect(result.session.accessVersion).toBe(1);

    expect(result.csrfToken).toBe('csrf-token-test');
    expect(result.refreshToken).toBe('refresh-token-test');

    expect(sessionRepository.save).toHaveBeenCalled();
    expect(refreshRepository.save).toHaveBeenCalled();

    expect(refreshRepository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        sessionId: 'session-1',
        tokenHash: 'hash-refresh-token-test',
      }),
    );
  });

  // Test 2 : je vérifie une session valide.
  it('accepte une session active', async () => {
    const session = {
      id: 'session-1',
      accountId: 'compte-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 60000),
    };

    sessionRepository.findOneBy.mockResolvedValue(session);

    const result = await service.verifyContext({
      accountId: 'compte-1',
      sessionId: 'session-1',
      tokenId: 'token-1',
    });

    expect(result).toEqual(session);
    expect(accountService.canAuthenticate).toHaveBeenCalled();
  });

  // Test 3 : je refuse une session révoquée.
  it('refuse une session révoquée', async () => {
    sessionRepository.findOneBy.mockResolvedValue({
      id: 'session-1',
      accountId: 'compte-1',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 60000),
    });

    await expect(
      service.verifyContext({
        accountId: 'compte-1',
        sessionId: 'session-1',
        tokenId: 'token-1',
      }),
    ).rejects.toThrow();
  });

  // Test 4 : je refuse une session expirée.
  it('refuse une session expirée', async () => {
    sessionRepository.findOneBy.mockResolvedValue({
      id: 'session-1',
      accountId: 'compte-1',
      revokedAt: null,
      expiresAt: new Date(Date.now() - 60000),
    });

    await expect(
      service.verifyContext({
        accountId: 'compte-1',
        sessionId: 'session-1',
        tokenId: 'token-1',
      }),
    ).rejects.toThrow();
  });

  // Test 5 : je révoque une session.
  it('révoque une session et ses refresh tokens', async () => {
    await service.revoke(
      manager as unknown as EntityManager,
      'session-1',
      'logout',
    );

    // Je vérifie que la session est révoquée.
    expect(sessionRepository.update).toHaveBeenCalledTimes(1);

    const updateCall = sessionRepository.update.mock.calls[0];

    expect(updateCall[0]).toBe('session-1');

    // Je vérifie la raison de la révocation.
    expect(updateCall[1]).toMatchObject({
      revocationReason: 'logout',
    });

    // Je vérifie la date de révocation.
    expect(updateCall[1].revokedAt).toBeInstanceOf(Date);

    // Je vérifie que les refresh tokens sont également révoqués.
    expect(queryBuilder.execute).toHaveBeenCalled();
  });

  // Test 6 : je révoque toutes les sessions d'un compte.
  it('révoque toutes les sessions actives', async () => {
    sessionRepository.findBy.mockResolvedValue([
      { id: 'session-1' },
      { id: 'session-2' },
    ]);

    await service.revokeAll(manager as unknown as EntityManager, 'compte-1');

    expect(sessionRepository.update).toHaveBeenCalledTimes(2);
    expect(queryBuilder.execute).toHaveBeenCalledTimes(2);
  });

  // Test 7 : je vérifie que la déconnexion utilise une transaction.
  it('révoque la session courante dans une transaction', async () => {
    await service.revokeCurrent('session-1', 'logout');

    expect(dataSource.transaction).toHaveBeenCalledTimes(1);

    expect(sessionRepository.update).toHaveBeenCalledWith(
      'session-1',
      expect.objectContaining({
        revocationReason: 'logout',
      }),
    );
  });
});
