import assert from 'node:assert/strict';
import test from 'node:test';
import { getNetworkConfig } from '../src/network.js';

test('uses safe Stellar Testnet defaults', () => {
  const config = getNetworkConfig({});

  assert.equal(config.network, 'testnet');
  assert.equal(config.horizonUrl, 'https://horizon-testnet.stellar.org');
  assert.equal(config.rpcUrl, 'https://soroban-testnet.stellar.org');
  assert.equal(config.networkPassphrase, 'Test SDF Network ; September 2015');
});

test('accepts null-prototype environment records', () => {
  const env = Object.create(null);
  env.STELLAR_NETWORK = 'testnet';

  assert.equal(getNetworkConfig(env).network, 'testnet');
});

test('rejects non-plain configuration objects', () => {
  const customPrototype = Object.create({ inherited: true });
  for (const value of [new Date(), new Map(), [], customPrototype]) {
    assert.throws(
      () => getNetworkConfig(value),
      /plain object/,
    );
  }
});

test('uses explicit network selection from STELLAR_NETWORK', () => {
  const config = getNetworkConfig({ STELLAR_NETWORK: 'testnet' });

  assert.equal(config.network, 'testnet');
  assert.equal(config.networkPassphrase, 'Test SDF Network ; September 2015');
});

test('rejects unsupported network identifiers', () => {
  assert.throws(() => getNetworkConfig({ STELLAR_NETWORK: 'mainnet' }), /Unsupported network/);
  assert.throws(() => getNetworkConfig({ STELLAR_NETWORK: 'futurenet' }), /Unsupported network/);
});

test('allows endpoint overrides without requiring secrets', () => {
  const config = getNetworkConfig({
    STELLAR_NETWORK: 'LOCAL',
    STELLAR_HORIZON_URL: 'http://127.0.0.1:8000',
    STELLAR_RPC_URL: 'http://127.0.0.1:8001',
  });

  assert.equal(config.horizonUrl, 'http://127.0.0.1:8000');
  assert.equal(config.rpcUrl, 'http://127.0.0.1:8001');
});

test('enforces endpoint transport policy without making network requests', () => {
  const cases = [
    {
      setting: 'STELLAR_HORIZON_URL',
      network: 'local',
      url: 'http://localhost:8000',
      accepted: true,
    },
    {
      setting: 'STELLAR_RPC_URL',
      network: 'local',
      url: 'http://127.0.0.1:8000/rpc',
      accepted: true,
    },
    {
      setting: 'STELLAR_HORIZON_URL',
      network: 'local',
      url: 'http://[::1]:8000',
      accepted: true,
    },
    {
      setting: 'STELLAR_RPC_URL',
      network: 'testnet',
      url: 'https://remote.example/rpc',
      accepted: true,
    },
    {
      setting: 'STELLAR_HORIZON_URL',
      network: 'testnet',
      url: 'http://remote.example',
      accepted: false,
    },
    {
      setting: 'STELLAR_HORIZON_URL',
      network: 'testnet',
      url: 'http://localhost.example',
      accepted: false,
    },
    {
      setting: 'STELLAR_RPC_URL',
      network: 'testnet',
      url: 'http://127.0.0.1.example/rpc',
      accepted: false,
    },
    {
      setting: 'STELLAR_HORIZON_URL',
      network: 'testnet',
      url: 'http://user:secret@remote.example',
      accepted: false,
    },
  ];
  const originalFetch = globalThis.fetch;
  let requestCount = 0;
  globalThis.fetch = () => {
    requestCount += 1;
    throw new Error('Endpoint validation must not make network requests.');
  };

  try {
    for (const { setting, network, url, accepted } of cases) {
      const env = {
        STELLAR_NETWORK: network,
        [setting]: url,
      };

      if (accepted) {
        const key = setting === 'STELLAR_HORIZON_URL' ? 'horizonUrl' : 'rpcUrl';
        assert.equal(getNetworkConfig(env)[key], url);
      } else {
        assert.throws(
          () => getNetworkConfig(env),
          (error) => {
            assert.ok(error instanceof Error);
            assert.match(error.message, new RegExp(setting));
            assert.doesNotMatch(
              error.message,
              /secret|remote\.example|localhost\.example|127\.0\.0\.1\.example/,
            );
            return true;
          },
        );
      }
    }

    assert.equal(requestCount, 0);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('rejects non-http(s) protocols', () => {
  assert.throws(
    () => getNetworkConfig({ STELLAR_HORIZON_URL: 'ftp://horizon-testnet.stellar.org' }),
    /protocol/i,
  );
  assert.throws(
    () => getNetworkConfig({ STELLAR_RPC_URL: 'ws://soroban-testnet.stellar.org' }),
    /protocol/i,
  );
});

test('rejects endpoints without a host', () => {
  assert.throws(
    () => getNetworkConfig({ STELLAR_HORIZON_URL: 'https://' }),
    /host/i,
  );
  assert.throws(
    () => getNetworkConfig({ STELLAR_RPC_URL: 'http://' }),
    /host/i,
  );
});

test('rejects malformed URLs', () => {
  assert.throws(() => getNetworkConfig({ STELLAR_HORIZON_URL: 'not a url' }), /Invalid/);
  assert.throws(() => getNetworkConfig({ STELLAR_RPC_URL: 'http://[::1' }), /Invalid/);
});

test('error messages do not echo credential-bearing URLs', () => {
  const secret = 'https://user:super-secret-pass@horizon-testnet.stellar.org';

  assert.throws(
    () => getNetworkConfig({ STELLAR_HORIZON_URL: secret }),
    (err) => {
      assert.ok(err instanceof Error);
      assert.ok(!err.message.includes('super-secret-pass'));
      assert.ok(!err.message.includes(secret));
      return true;
    },
  );
});


test('uses Stellar Quickstart local defaults when STELLAR_NETWORK=LOCAL', () => {
  const config = getNetworkConfig({ STELLAR_NETWORK: 'LOCAL' });

  assert.equal(config.network, 'local');
  assert.equal(config.horizonUrl, 'http://127.0.0.1:8000');
  assert.equal(config.rpcUrl, 'http://127.0.0.1:8000/rpc');
  assert.equal(config.networkPassphrase, 'Standalone Network ; February 2017');
});

test('selects passphrase by network without requiring an explicit override', () => {
  const testnet = getNetworkConfig({ STELLAR_NETWORK: 'TESTNET' });
  const local = getNetworkConfig({ STELLAR_NETWORK: 'LOCAL' });

  assert.equal(testnet.networkPassphrase, 'Test SDF Network ; September 2015');
  assert.equal(local.networkPassphrase, 'Standalone Network ; February 2017');
});

test('allows explicit passphrase override for custom networks', () => {
  const config = getNetworkConfig({
    STELLAR_NETWORK: 'LOCAL',
    STELLAR_NETWORK_PASSPHRASE: 'My Custom Passphrase',
  });

  assert.equal(config.network, 'local');
  assert.equal(config.networkPassphrase, 'My Custom Passphrase');
});
