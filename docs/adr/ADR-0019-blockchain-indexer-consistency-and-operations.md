# ADR-0019: Blockchain Indexer Consistency and Operations Boundaries

- **Status:** Proposed  
- **Date:** 2026-09-15
- **Decision owners:** StellarForge Core Team
- **Related:** ADR-0004 (Security Baseline), v1 Readiness Contract

## Context

Blockchain indexer internals are explicitly gated as post-v1 architecture in `docs/contributing/wave-architecture.md`. No indexer implementation is part of the current CLI MVP.

A blockchain indexer is infrastructure that consumes ledger data from a Stellar network (Mainnet, Testnet, or local Standalone), processes it into a queryable form, and exposes it to applications for efficient access to historical or current on-chain state. Use cases include:
- **Event querying**: Applications need to find contract events by topic, contract ID, or time range.
- **Account history**: Users want to see all transactions affecting a specific account.
- **Contract state snapshots**: Developers need historical views of contract storage.
- **Analytics and monitoring**: Dashboards aggregate metrics from indexed data.

Building a production-grade blockchain indexer involves significant complexity:
- **Consistency guarantees**: How does the indexer handle chain reorganizations (reorgs), missed ledgers, or duplicate events?
- **Data provenance**: How do consumers know the indexed data is trustworthy and unaltered?
- **Schema evolution**: How does the indexer adapt when Stellar protocol upgrades change ledger structure or add new data fields?
- **Performance and scale**: Can the indexer keep up with network throughput? Can it backfill historical data efficiently?
- **Operational boundaries**: What networks, data sources, and query patterns are supported?

This ADR defines the architecture, consistency model, operational constraints, and implementation boundaries for a future indexer capability in StellarForge CLI or its ecosystem.

## Problem Statement

Enable StellarForge-based dApps and tools to efficiently query historical and current Stellar blockchain state without directly polling Horizon or Soroban RPC for every lookup, while ensuring:
- **Consistency**: Indexed data reflects a coherent view of the chain, accounting for reorgs and finality.
- **Completeness**: No ledgers, transactions, or events are silently skipped (or skipped events are explicitly flagged).
- **Provenance**: Consumers can verify indexed data against canonical sources.
- **Recoverability**: The indexer can recover from missed ledgers, corrupted state, or operational failures without full re-indexing.
- **Bounded resource usage**: The indexer does not grow unbounded in storage or memory, and does not overwhelm upstream data sources with requests.

## Non-Goals (Out of Scope)

- **v1 implementation**: This ADR defines the architecture for a post-v1 feature. No indexer is built or shipped with v1.
- **Hosted indexer service**: This ADR focuses on self-hosted or local indexer architecture. A future hosted/managed indexer service is a separate decision.
- **Full-node operation**: The indexer is a consumer of Stellar network data (via Horizon, Soroban RPC, or Captive Core), not a full Stellar validator node.
- **Real-time streaming guarantees**: The indexer provides near-real-time data with best-effort latency, not hard real-time guarantees.
- **Multi-chain indexing**: This ADR addresses Stellar indexing only. Cross-chain or multi-protocol indexing is out of scope.
- **SQL query language**: The indexer may expose a REST API, GraphQL, or native TypeScript SDK, but not necessarily arbitrary SQL queries.

## Constraints and Requirements

### Consistency and Finality

1. **Finality awareness**: Stellar ledgers become final once they are closed and confirmed by the network. The indexer must distinguish between:
   - **Confirmed ledgers**: Ledgers that have been closed and are unlikely to be reorganized.
   - **Pending or recent ledgers**: Ledgers that might be subject to reorg (though Stellar's SCP consensus makes this rare).
   
2. **Reorg handling**: If a ledger is reorganized (replaced by a different ledger at the same height due to network partition or consensus edge case), the indexer must:
   - Detect the reorg by comparing ledger hashes at known heights.
   - Roll back indexed data from the replaced ledger.
   - Re-index the new ledger at that height.
   - Emit a warning or audit log entry documenting the reorg.

3. **Gap detection**: If the indexer misses ledgers (due to downtime, network errors, or rate limiting), it must:
   - Detect the gap by comparing the last indexed ledger sequence with the current network sequence.
   - Backfill missing ledgers in order before resuming live indexing.
   - Mark any queries that span a gap as "potentially incomplete" until the gap is filled.

4. **Checkpoint consistency**: The indexer maintains checkpoints (e.g., every 1000 ledgers) that include:
   - Last indexed ledger sequence and hash
   - Cumulative event and transaction counts
   - Schema version
   - Timestamp of last successful sync

### Data Sources and Networks

1. **Supported networks**: The indexer can target:
   - **Mainnet**: Production Stellar network
   - **Testnet**: Public test network
   - **Standalone**: Local Stellar network (e.g., for development)
   
2. **Data source priority**:
   - **Primary**: Horizon API for transactions, operations, and account history
   - **Secondary**: Soroban RPC for contract events, state snapshots, and simulation results
   - **Tertiary**: Captive Core (optional, for direct ledger stream access without Horizon dependency)

3. **Rate limiting and backpressure**: The indexer must respect upstream rate limits by:
   - Using exponential backoff for retries
   - Pacing requests to stay below Horizon/RPC limits (e.g., 100 req/sec for public Horizon)
   - Pausing live indexing if backfill is falling behind

### Schema and Evolution

1. **Versioned schema**: The indexer database schema (SQL, NoSQL, or document store) is versioned:
   - Each schema version is tagged (e.g., `v1`, `v2`).
   - Schema migrations are automated and tested.
   - The indexer refuses to start if the schema version is incompatible with the codebase.

2. **Protocol upgrade handling**: When Stellar protocol upgrades (e.g., CAP-0046 adds new ledger entry types), the indexer must:
   - Detect the protocol version from ledger metadata.
   - Apply schema migrations to accommodate new fields or entry types.
   - Continue indexing older ledgers with the old schema.
   - Optionally trigger a re-index if the upgrade changes interpretation of existing data.

3. **Backward compatibility**: Queries against historical data must work even after schema evolution, using view layers or compatibility shims if necessary.

### Storage and Retention

1. **Storage backend**: The indexer supports pluggable storage backends:
   - **PostgreSQL**: Recommended for structured queries, transactions, and analytics.
   - **SQLite**: For local development or small-scale indexing.
   - **Cloud storage**: Optional support for managed databases (e.g., Supabase, AWS RDS).

2. **Data retention policy**: The indexer allows configurable retention:
   - **Full history**: Index all ledgers from genesis (or a specified starting ledger).
   - **Rolling window**: Index only the last N ledgers (e.g., last 1 million ledgers ≈ 7 days).
   - **Pruning**: Optionally prune old data while retaining aggregated summaries or checkpoints.

3. **Disk usage bounds**: The indexer estimates storage requirements and warns users if disk space is insufficient before starting.

### Query API and Performance

1. **Supported query types**:
   - **Account history**: All transactions/operations for a given account ID.
   - **Contract events**: Events emitted by a contract, filtered by topic or time range.
   - **Ledger lookup**: Fetch a specific ledger by sequence number or hash.
   - **Transaction lookup**: Fetch a transaction by hash.
   - **Contract state**: Query contract storage entries at a specific ledger.

2. **Pagination**: All multi-result queries support cursor-based pagination to avoid unbounded result sets.

3. **Indexing latency**: The indexer aims for:
   - **Live sync**: Less than 10 seconds behind the network head under normal load.
   - **Backfill**: At least 1000 ledgers/minute when catching up from behind.

4. **Query latency**: Typical queries (e.g., recent events for a contract) return in under 100ms with proper indexing.

### Operational and Reliability

1. **Stateful operation**: The indexer maintains persistent state (last indexed ledger, checkpoints) across restarts.

2. **Idempotent re-indexing**: Running the indexer against the same ledger range multiple times produces the same result (no duplicate entries).

3. **Health checks**: The indexer exposes:
   - **Status endpoint**: Current sync status (last ledger, lag, gaps).
   - **Readiness check**: Is the indexer caught up and ready to serve queries?
   - **Metrics**: Throughput (ledgers/sec), query latency, error rates.

4. **Failure recovery**: The indexer recovers gracefully from:
   - **Network errors**: Retry with backoff.
   - **Upstream unavailability**: Pause and resume when upstream is reachable.
   - **Corrupt state**: Detect checksum mismatches and trigger re-index from last valid checkpoint.

### Security and Provenance

1. **Data integrity**: Each indexed ledger is associated with its canonical ledger hash. Consumers can verify indexed data by:
   - Fetching the same ledger from Horizon.
   - Comparing hashes.

2. **No secret exposure**: The indexer does not store or log private keys, seed phrases, or other sensitive user data.

3. **Access control**: The indexer API can optionally require authentication (e.g., API keys, OAuth) if deployed in a shared environment.

4. **Audit logs**: The indexer logs:
   - Start/stop events
   - Reorg detections
   - Gap detections and backfills
   - Schema migrations

## Proposed Architecture

### High-Level Components

```
┌─────────────────────────────────────────────────────────────┐
│                     Stellar Network                          │
│  (Mainnet, Testnet, or Standalone)                          │
└──────────────┬───────────────────────────┬──────────────────┘
               │                           │
               ▼                           ▼
      ┌────────────────┐          ┌────────────────┐
      │  Horizon API   │          │  Soroban RPC   │
      └────────┬───────┘          └────────┬───────┘
               │                           │
               └───────────┬───────────────┘
                           │
                           ▼
            ┌──────────────────────────────┐
            │   Ingestion Layer             │
            │  - Ledger fetcher             │
            │  - Reorg detector             │
            │  - Gap checker                │
            │  - Backfill coordinator       │
            └──────────────┬───────────────┘
                           │
                           ▼
            ┌──────────────────────────────┐
            │   Processing Layer            │
            │  - Transaction parser         │
            │  - Event extractor            │
            │  - State delta builder        │
            └──────────────┬───────────────┘
                           │
                           ▼
            ┌──────────────────────────────┐
            │   Storage Layer               │
            │  - PostgreSQL / SQLite        │
            │  - Ledgers, transactions,     │
            │    events, contract state     │
            │  - Checkpoints                │
            └──────────────┬───────────────┘
                           │
                           ▼
            ┌──────────────────────────────┐
            │   Query API                   │
            │  - REST or GraphQL            │
            │  - TypeScript SDK (optional)  │
            │  - Pagination, filtering      │
            └───────────────────────────────┘
                           │
                           ▼
            ┌──────────────────────────────┐
            │   dApp / Frontend             │
            │  - Event listeners            │
            │  - Account history UI         │
            │  - Analytics dashboard        │
            └───────────────────────────────┘
```

### Ingestion Layer

**Responsibilities**:
- Fetch ledgers from Horizon or Soroban RPC in order.
- Detect reorgs by comparing ledger hashes.
- Identify gaps and trigger backfills.
- Respect rate limits and handle retries.

**Implementation**:
- **Live sync**: Poll Horizon `/ledgers?order=desc&limit=1` every 5 seconds to get the latest ledger sequence.
- **Backfill**: Fetch ledgers in ascending order from the last checkpoint to the network head.
- **Reorg detection**: After fetching ledger `N`, compare `ledger_hash` with the previously indexed ledger `N-1`'s `header.next_ledger_hash`. If mismatch, reorg detected.

**Pseudocode**:
```typescript
async function ingestLedgers() {
  let lastIndexedSeq = await getLastCheckpointSequence();
  
  while (true) {
    const latestSeq = await fetchLatestLedgerSequence();
    
    if (lastIndexedSeq < latestSeq - 1) {
      // Gap detected, backfill
      for (let seq = lastIndexedSeq + 1; seq < latestSeq; seq++) {
        await ingestLedger(seq);
      }
    }
    
    const ledger = await fetchLedger(latestSeq);
    
    if (await detectReorg(ledger)) {
      await rollbackLedger(lastIndexedSeq);
      lastIndexedSeq -= 1;
      continue;
    }
    
    await processLedger(ledger);
    lastIndexedSeq = latestSeq;
    await saveCheckpoint(lastIndexedSeq, ledger.hash);
    
    await sleep(5000); // Poll interval
  }
}
```

### Processing Layer

**Responsibilities**:
- Parse ledger XDR to extract transactions, operations, and events.
- Normalize data into the schema.
- Compute derived fields (e.g., cumulative event counts, account balances).

**Implementation**:
- **Transaction parsing**: Use Stellar SDK to decode `TransactionEnvelope` XDR from Horizon responses.
- **Event extraction**: Parse Soroban contract events from `result_meta_xdr`.
- **Delta computation**: Compare ledger `N` state with ledger `N-1` to identify changes in contract storage or account balances.

### Storage Layer

**Schema (PostgreSQL example)**:
```sql
CREATE TABLE ledgers (
  sequence BIGINT PRIMARY KEY,
  hash TEXT NOT NULL,
  closed_at TIMESTAMP NOT NULL,
  protocol_version INT NOT NULL,
  transaction_count INT NOT NULL,
  operation_count INT NOT NULL
);

CREATE TABLE transactions (
  hash TEXT PRIMARY KEY,
  ledger_sequence BIGINT NOT NULL REFERENCES ledgers(sequence),
  source_account TEXT NOT NULL,
  fee_charged BIGINT NOT NULL,
  result_code TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL
);

CREATE TABLE contract_events (
  id BIGSERIAL PRIMARY KEY,
  ledger_sequence BIGINT NOT NULL REFERENCES ledgers(sequence),
  transaction_hash TEXT NOT NULL REFERENCES transactions(hash),
  contract_id TEXT NOT NULL,
  topic_1 TEXT,
  topic_2 TEXT,
  topic_3 TEXT,
  topic_4 TEXT,
  data JSONB NOT NULL,
  created_at TIMESTAMP NOT NULL
);

CREATE INDEX idx_events_contract ON contract_events(contract_id, ledger_sequence);
CREATE INDEX idx_events_topics ON contract_events(topic_1, topic_2);

CREATE TABLE checkpoints (
  id SERIAL PRIMARY KEY,
  last_ledger_sequence BIGINT NOT NULL,
  last_ledger_hash TEXT NOT NULL,
  created_at TIMESTAMP NOT NULL
);
```

**Checkpoint strategy**:
- Save a checkpoint every 1000 ledgers.
- On restart, resume from the last checkpoint.
- If the last checkpoint ledger hash doesn't match Horizon, re-index from an earlier checkpoint.

### Query API

**REST endpoints**:
- `GET /api/ledgers/:sequence` — Fetch ledger by sequence
- `GET /api/transactions/:hash` — Fetch transaction by hash
- `GET /api/accounts/:id/transactions` — Account transaction history (paginated)
- `GET /api/contracts/:id/events` — Contract events (paginated, filterable by topic)
- `GET /api/status` — Indexer sync status

**Example response**:
```json
{
  "last_indexed_ledger": 123456,
  "latest_network_ledger": 123460,
  "lag_seconds": 15,
  "gaps": [],
  "status": "syncing"
}
```

## Alternatives Considered

### Alternative 1: Use Existing Indexers (Subsquid, The Graph, etc.)

**Description**: Instead of building a custom indexer, integrate with existing blockchain indexing platforms.

**Pros**:
- Faster time-to-market.
- Maintained by dedicated teams.
- Multi-chain support.

**Cons**:
- Adds external dependency.
- May not support all Stellar-specific features (e.g., Soroban contract state snapshots).
- Hosted options introduce cost and trust boundaries.

**Decision**: Accepted as a hybrid approach. StellarForge can integrate with existing indexers where available, but should define the architecture for a self-hosted indexer as a fallback or for advanced use cases.

### Alternative 2: In-Process SQLite Indexer

**Description**: Embed a lightweight SQLite indexer directly in the CLI, avoiding the need for a separate database server.

**Pros**:
- Zero-config for local development.
- No network overhead.

**Cons**:
- Limited scalability.
- Single-process access (no concurrent readers/writers).
- Not suitable for production dApps.

**Decision**: Accepted for local development and testing. Production deployments should use PostgreSQL or a managed database.

### Alternative 3: Event-Sourcing with Kafka/RabbitMQ

**Description**: Stream ledger data through a message queue, allowing multiple consumers to process events independently.

**Pros**:
- Decouples ingestion from processing.
- Supports multiple downstream consumers (analytics, notifications, etc.).

**Cons**:
- Adds operational complexity (Kafka cluster, partition management).
- Overkill for single-consumer use cases.

**Decision**: Rejected for MVP. Event-sourcing is a future enhancement for multi-consumer architectures.

## Implementation Roadmap

### Phase 1: Architecture and Prototyping (Post-V1)
- Publish this ADR for maintainer review.
- Build a proof-of-concept indexer that:
  - Ingests ledgers from Horizon.
  - Stores data in SQLite.
  - Exposes a simple REST API.
- Measure performance and identify bottlenecks.

### Phase 2: Reorg and Gap Handling
- Implement reorg detection and rollback logic.
- Add gap detection and backfill coordinator.
- Write integration tests that simulate reorgs and missed ledgers.

### Phase 3: Soroban Event Indexing
- Extend the processing layer to parse contract events from `result_meta_xdr`.
- Index events with topic-based filtering.
- Add contract state snapshot support.

### Phase 4: PostgreSQL and Production Hardening
- Migrate schema to PostgreSQL.
- Add connection pooling, prepared statements, and batch inserts.
- Implement health checks and metrics endpoints.

### Phase 5: Operational Tooling
- Build CLI commands:
  - `stellarforge indexer start` — Start the indexer.
  - `stellarforge indexer status` — Show sync status.
  - `stellarforge indexer backfill --from 100000 --to 200000` — Backfill a range.
- Add Docker Compose setup for local development.

### Phase 6: Documentation and Release
- Write indexer setup and operation guide.
- Document query API with examples.
- Release behind a feature flag initially, then promote to stable after soak period.

## Decision

**Recommendation**: Approve this ADR as the architecture blueprint for a blockchain indexer in a post-v1 release.

**Decision Owner**: StellarForge Core Team (requires maintainer consensus before implementation begins).

**Next Steps**:
1. Maintainer review and approval of this ADR.
2. Prototype ingestion and storage layers to validate performance assumptions.
3. Community RFC period for feedback on schema design and query API.
4. Issue creation for Phase 1 implementation work.

## Open Questions

1. **Captive Core integration**: Should the indexer support direct Stellar Core integration for lower latency and reduced Horizon dependency?
   - **Recommendation**: Defer to Phase 7+. Captive Core adds complexity; Horizon is sufficient for MVP.

2. **Multi-tenancy**: Should a single indexer instance support multiple contracts or accounts, or one indexer per project?
   - **Recommendation**: One indexer per project initially. Multi-tenancy is a future enhancement.

3. **Real-time subscriptions**: Should the indexer support WebSocket or SSE for live event streams?
   - **Recommendation**: Yes, add in Phase 4. Polling is acceptable for MVP.

4. **Prune strategy**: How should old data be pruned while preserving audit trail?
   - **Recommendation**: Archive old ledgers to cold storage (S3, etc.) and retain only aggregated summaries.

## References

- [Stellar Ledger Structure](https://developers.stellar.org/docs/learn/fundamentals/stellar-data-structures/ledgers)
- [Horizon API Reference](https://developers.stellar.org/docs/data/horizon/api-reference)
- [Soroban RPC Methods](https://developers.stellar.org/docs/data/rpc/api-reference)
- [Subsquid Docs](https://docs.subsquid.io/) (Existing indexer for reference)
- [The Graph Protocol](https://thegraph.com/) (Existing indexer for reference)
- ADR-0004: CLI Security Baseline
