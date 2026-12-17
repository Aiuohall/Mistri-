import { UnauthorizedException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { generateKeyPairSync } from 'crypto';
import { sign } from 'jsonwebtoken';

import type { EnvironmentVariables } from '../config/environment.validation';
import { SupabaseJwtVerifier } from './supabase-jwt-verifier.service';

const userId = '5e50ac6e-0e81-4952-a6c4-c37fb936af5e';
const issuer = 'https://example.supabase.co/auth/v1';

interface MockedJwksClient {
  getSigningKey: jest.Mock<Promise<{ getPublicKey: () => string }>, [string]>;
}

function createVerifier(): {
  verifier: SupabaseJwtVerifier;
  privateKey: ReturnType<typeof generateKeyPairSync>['privateKey'];
} {
  const config = {
    getOrThrow: jest.fn((key: keyof EnvironmentVariables) => {
      const values: Pick<EnvironmentVariables, 'SUPABASE_URL' | 'SUPABASE_JWT_AUDIENCE'> = {
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_JWT_AUDIENCE: 'authenticated',
      };

      return values[key as keyof typeof values];
    }),
    get: jest.fn((key: keyof EnvironmentVariables) =>
      key === 'SUPABASE_SERVICE_ROLE_KEY' ? 'sb_secret_test' : 'sb_publishable_test',
    ),
  } as unknown as ConfigService<EnvironmentVariables, true>;
  const verifier = new SupabaseJwtVerifier(config);
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const mockedVerifier = verifier as unknown as { jwksClient: MockedJwksClient };

  mockedVerifier.jwksClient = {
    getSigningKey: jest.fn().mockResolvedValue({
      getPublicKey: () => publicKey.export({ format: 'pem', type: 'spki' }).toString(),
    }),
  };

  return { verifier, privateKey };
}

describe('SupabaseJwtVerifier', () => {
  it('accepts a correctly signed Supabase access token', async () => {
    const { verifier, privateKey } = createVerifier();
    const token = sign({ email: 'driver@example.com' }, privateKey, {
      algorithm: 'RS256',
      audience: 'authenticated',
      issuer,
      keyid: 'test-key',
      subject: userId,
    });

    await expect(verifier.verifyAccessToken(token)).resolves.toEqual({
      id: userId,
      email: 'driver@example.com',
    });
  });

  it('rejects a token with the wrong audience', async () => {
    const { verifier, privateKey } = createVerifier();
    const token = sign({}, privateKey, {
      algorithm: 'RS256',
      audience: 'another-app',
      issuer,
      keyid: 'test-key',
      subject: userId,
    });

    await expect(verifier.verifyAccessToken(token)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a token from another issuer', async () => {
    const { verifier, privateKey } = createVerifier();
    const token = sign({}, privateKey, {
      algorithm: 'RS256',
      audience: 'authenticated',
      issuer: 'https://another-project.supabase.co/auth/v1',
      keyid: 'test-key',
      subject: userId,
    });

    await expect(verifier.verifyAccessToken(token)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects an HMAC token even when its claims look valid', async () => {
    const { verifier } = createVerifier();
    const token = sign({}, 'attacker-controlled-secret', {
      algorithm: 'HS256',
      audience: 'authenticated',
      issuer,
      keyid: 'test-key',
      subject: userId,
    });

    await expect(verifier.verifyAccessToken(token)).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('accepts a legacy session only when the project auth server confirms its subject', async () => {
    const { verifier } = createVerifier();
    const token = sign({}, 'local-test-fixture', {
      algorithm: 'HS256',
      audience: 'authenticated',
      issuer,
      subject: userId,
      expiresIn: 60,
    });
    const fetcher = jest.spyOn(globalThis, 'fetch');
    try {
      fetcher
        .mockResolvedValueOnce(Response.json({ id: userId }))
        .mockResolvedValueOnce(Response.json({ id: 'different' }))
        .mockResolvedValueOnce(new Response(null, { status: 401 }));
      await expect(verifier.verifyAccessToken(token)).resolves.toEqual({ id: userId });
      await expect(verifier.verifyAccessToken(token)).rejects.toBeInstanceOf(UnauthorizedException);
      await expect(verifier.verifyAccessToken(token)).rejects.toBeInstanceOf(UnauthorizedException);
    } finally {
      fetcher.mockRestore();
    }
  });

  it('rejects deleted or revoked Supabase users during active-user checks', async () => {
    const { verifier } = createVerifier();
    const fetcher = jest.spyOn(globalThis, 'fetch');
    try {
      fetcher
        .mockResolvedValueOnce(Response.json({ id: userId }))
        .mockResolvedValueOnce(new Response(null, { status: 401 }))
        .mockResolvedValueOnce(new Response(null, { status: 404 }))
        .mockResolvedValueOnce(
          Response.json({ id: userId, deleted_at: '2026-12-17T00:00:00.000Z' }),
        );

      await expect(verifier.assertActiveAuthUser('tok', userId)).resolves.toBeUndefined();
      await expect(verifier.assertActiveAuthUser('tok', userId)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      await expect(verifier.assertActiveAuthUser('tok', userId)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
      await expect(verifier.assertActiveAuthUser('tok', userId)).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    } finally {
      fetcher.mockRestore();
    }
  });

  it('deletes users from Supabase Auth via admin API when service role key is configured', async () => {
    const { verifier } = createVerifier();
    const fetcher = jest.spyOn(globalThis, 'fetch');
    try {
      fetcher.mockResolvedValueOnce(new Response(null, { status: 200 }));
      await expect(verifier.deleteAuthUser(userId)).resolves.toBe(true);
      expect(fetcher).toHaveBeenCalledWith(
        `https://example.supabase.co/auth/v1/admin/users/${userId}`,
        expect.objectContaining({ method: 'DELETE' }),
      );
    } finally {
      fetcher.mockRestore();
    }
  });
});
