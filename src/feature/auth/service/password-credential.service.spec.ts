import type { EntityManager } from 'typeorm';

import { PasswordCredentialService } from './password-credential.service';
import { PasswordCredentialEntity } from '../entities/password-credential.entity';

// Je définis les informations nécessaires pour mes tests.
type TestCredential = {
  accountId: string;
  passwordHash: string;
};

describe('PasswordCredentialService', () => {
  let service: PasswordCredentialService;

  // Je prépare une fausse requête SQL.
  const queryBuilder = {
    update: jest.fn().mockReturnThis(),

    set: jest
      .fn((values: Record<string, unknown>) => {
        void values;
      })
      .mockReturnThis(),

    where: jest.fn().mockReturnThis(),

    andWhere: jest.fn().mockReturnThis(),

    execute: jest.fn(() => Promise.resolve({ affected: 1 })),
  };

  // Je prépare une fausse base de données.
  const repository = {
    findOneBy: jest.fn((criteria: unknown): Promise<TestCredential | null> => {
      void criteria;
      return Promise.resolve(null);
    }),

    create: jest.fn((data: Record<string, unknown>) => data),

    save: jest.fn((data: Record<string, unknown>) => Promise.resolve(data)),

    update: jest.fn((id: string, data: Record<string, unknown>) => {
      void id;
      void data;

      return Promise.resolve({ affected: 1 });
    }),

    createQueryBuilder: jest.fn(() => queryBuilder),
  };

  // Je prépare un faux gestionnaire de transactions.
  const manager = {
    getRepository: jest.fn((entity: unknown) => {
      void entity;
      return repository;
    }),
  };

  // Je simule le hachage du mot de passe.
  const passwordHasher = {
    hash: jest.fn((password: string) => {
      void password;

      return Promise.resolve('$argon2id$hash-test');
    }),
  };

  // Je simule les paramètres de sécurité.
  const envService = {
    get: jest.fn((key: string): number | undefined => {
      if (key === 'AUTH_PASSWORD_MAX_ATTEMPTS') {
        return 5;
      }

      if (key === 'AUTH_PASSWORD_LOCKOUT_SECONDS') {
        return 900;
      }

      return undefined;
    }),
  };

  beforeEach(() => {
    // Je réinitialise les appels entre les tests.
    jest.clearAllMocks();

    // Je prépare les résultats par défaut.
    repository.findOneBy.mockResolvedValue(null);

    repository.create.mockImplementation(
      (data: Record<string, unknown>) => data,
    );

    repository.save.mockImplementation((data: Record<string, unknown>) =>
      Promise.resolve(data),
    );

    repository.update.mockResolvedValue({
      affected: 1,
    });

    repository.createQueryBuilder.mockReturnValue(queryBuilder);

    queryBuilder.update.mockReturnThis();
    queryBuilder.set.mockReturnThis();
    queryBuilder.where.mockReturnThis();
    queryBuilder.andWhere.mockReturnThis();

    queryBuilder.execute.mockResolvedValue({
      affected: 1,
    });

    manager.getRepository.mockReturnValue(repository);

    passwordHasher.hash.mockResolvedValue('$argon2id$hash-test');

    // Je crée mon service avec les dépendances fictives.
    service = new PasswordCredentialService(
      repository as never,
      passwordHasher as never,
      envService as never,
    );
  });

  // Test 1 : je recherche le mot de passe d'un compte.
  it('recherche les identifiants de connexion', async () => {
    const credential = {
      accountId: 'compte-1',
      passwordHash: 'hash-test',
    };

    repository.findOneBy.mockResolvedValue(credential);

    const result = await service.findByAccountId('compte-1');

    expect(result).toEqual(credential);

    expect(repository.findOneBy).toHaveBeenCalledWith({
      accountId: 'compte-1',
    });
  });

  // Test 2 : je vérifie le cas où le compte n'existe pas.
  it('retourne null si aucun mot de passe existe', async () => {
    repository.findOneBy.mockResolvedValue(null);

    const result = await service.findByAccountId('inconnu');

    expect(result).toBeNull();
  });

  // Test 3 : je recherche dans une transaction.
  it('recherche les identifiants dans une transaction', async () => {
    repository.findOneBy.mockResolvedValue(null);

    await service.findByAccountIdInTransaction(
      manager as unknown as EntityManager,
      'compte-1',
    );

    expect(manager.getRepository).toHaveBeenCalledWith(
      PasswordCredentialEntity,
    );

    expect(repository.findOneBy).toHaveBeenCalledWith({
      accountId: 'compte-1',
    });
  });

  // Test 4 : je vérifie que le mot de passe est haché.
  it('crée un mot de passe haché', async () => {
    const result = await service.create(
      manager as unknown as EntityManager,
      'compte-1',
      'MonMotDePasseDeTest123!',
    );

    expect(passwordHasher.hash).toHaveBeenCalledWith('MonMotDePasseDeTest123!');

    expect(repository.create).toHaveBeenCalledWith(
      expect.objectContaining({
        accountId: 'compte-1',
        passwordHash: '$argon2id$hash-test',
        hashVersion: 'argon2id-v1',
        failedAttempts: 0,
        lockedUntil: null,
      }),
    );

    expect(repository.save).toHaveBeenCalled();

    expect(result.passwordHash).toBe('$argon2id$hash-test');
  });

  // Test 5 : je vérifie le comptage des erreurs.
  it('enregistre une tentative échouée', async () => {
    await service.recordFailedAttempt(
      manager as unknown as EntityManager,
      'credential-1',
    );

    // Je vérifie que la bonne entité est mise à jour.
    expect(queryBuilder.update).toHaveBeenCalledWith(PasswordCredentialEntity);

    expect(queryBuilder.set).toHaveBeenCalledTimes(1);

    // Je récupère les modifications préparées pour PostgreSQL.
    const modifications = queryBuilder.set.mock.calls[0][0];

    // Je vérifie que les champs sont calculés par des fonctions SQL.
    expect(typeof modifications.failedAttempts).toBe('function');

    expect(typeof modifications.lastFailedAt).toBe('function');

    expect(typeof modifications.lockedUntil).toBe('function');

    expect(queryBuilder.where).toHaveBeenCalledWith('id = :credentialId', {
      credentialId: 'credential-1',
    });

    expect(queryBuilder.execute).toHaveBeenCalled();
  });

  // Test 6 : je vérifie les paramètres de verrouillage.
  it('utilise les limites de sécurité configurées', async () => {
    await service.recordFailedAttempt(
      manager as unknown as EntityManager,
      'credential-1',
    );

    expect(envService.get).toHaveBeenCalledWith('AUTH_PASSWORD_MAX_ATTEMPTS');

    expect(envService.get).toHaveBeenCalledWith(
      'AUTH_PASSWORD_LOCKOUT_SECONDS',
    );
  });

  // Test 7 : je remets le compteur à zéro après un succès.
  it('réinitialise les erreurs après une connexion réussie', async () => {
    await service.recordSuccessfulUse(
      manager as unknown as EntityManager,
      'credential-1',
    );

    expect(repository.update).toHaveBeenCalledWith(
      'credential-1',
      expect.objectContaining({
        failedAttempts: 0,
        lockedUntil: null,
      }),
    );

    // Je vérifie également la date de dernière utilisation.
    const modifications = repository.update.mock.calls[0][1];

    expect(modifications.lastUsedAt).toBeInstanceOf(Date);
  });
});
