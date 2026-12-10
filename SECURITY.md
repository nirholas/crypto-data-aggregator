# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 1.x.x   | :white_check_mark: |

## Reporting a Vulnerability

We take security seriously. If you discover a security vulnerability, please report it responsibly.

### How to Report

1. **DO NOT** open a public GitHub issue for security vulnerabilities
2. Email: security@crypto-data-aggregator.modelcontextprotocol.name (or open a private security advisory)
3. Include:
   - Description of the vulnerability
   - Steps to reproduce
   - Potential impact
   - Suggested fix (if any)

### What to Expect

- **Response time**: Within 48 hours
- **Resolution timeline**: Critical issues within 7 days
- **Credit**: We'll credit you in the fix (unless you prefer anonymity)

### Scope

**In scope:**
- API endpoints (`/api/*`)
- Authentication/authorization issues
- Data exposure vulnerabilities
- Injection attacks (SQL, XSS, etc.)
- Rate limiting bypasses
- CORS misconfigurations

**Out of scope:**
- Third-party dependencies (report to them directly)
- Social engineering attacks
- Physical attacks
- DoS attacks on infrastructure

## Security Measures

This project implements:

- ✅ Security headers (CSP, X-Content-Type-Options, etc.)
- ✅ Rate limiting
- ✅ Input validation and sanitization
- ✅ CORS configuration
- ✅ Dependency scanning (Dependabot)
- ✅ Code scanning (CodeQL)
- ✅ No secrets in code

## Best Practices for Users

When using this API:

1. **Don't store sensitive data** - This is a public API
2. **Implement your own rate limiting** - Be a good citizen
3. **Validate responses** - Don't trust any external data
4. **Use HTTPS** - Always use the HTTPS endpoint

## Contact

For security concerns: Open a [GitHub Security Advisory](https://github.com/nirholas/free-crypto-news/security/advisories/new)

<!-- pq-crypto:start -->
## Cryptography and post-quantum readiness

Reviewed 2026-12-10 against NIST FIPS 203 (ML-KEM), FIPS 204 (ML-DSA) and FIPS 205 (SLH-DSA), NIST IR 8547 and NSA CNSA 2.0.

| Area | What this repository uses | Quantum status |
|---|---|---|
| Transport (Node.js) | TLS comes from the OpenSSL bundled with Node. `engines.node` is `^22.20.0 \|\| >=24.5.0`. | Node 22.20+ and 24.5+ bundle OpenSSL 3.5, which offers the hybrid X25519MLKEM768 key exchange (X25519 plus ML-KEM-768, FIPS 203) by default. Node 18 and 20 are end of life and bundle OpenSSL 3.0, which cannot negotiate it. |
| Transport (Go) | `crypto/tls` from the Go toolchain. `go.mod` declares Go 1.24. | Go 1.24 and later enable X25519MLKEM768 by default. |
| Transport (Python) | Python's `ssl` module uses the OpenSSL it was built against. | X25519MLKEM768 needs OpenSSL 3.5 or later: Debian trixie (the current `python:*-slim` base) or Alpine 3.22+. Bookworm-based images ship OpenSSL 3.0 and cannot negotiate it. |
| Transport (Rust) | TLS from the crates in `Cargo.toml`. | Current rustls 0.23 releases with the aws-lc-rs provider offer X25519MLKEM768 by default; native-tls follows the system OpenSSL (3.5+ needed). |
| EVM keys | EVM accounts and transactions are signed with secp256k1 ECDSA. | Quantum-vulnerable, on the same IR 8547 dates as ECDSA. Only an EVM chain protocol change (for example account abstraction with a post-quantum verifier) can move account keys. |
| Session tokens | HS256 JWTs (HMAC-SHA-256) through `jose` in `src/lib/auth.ts`, keyed by `AUTH_SECRET`. Production refuses to sign or verify without it. | HMAC is symmetric, so Shor's algorithm does not apply; with a 256-bit key Grover search leaves about 128-bit security. No change needed. |
| Stored exchange credentials | AES-256-GCM with a random 16-byte IV in `src/lib/exchange-sync.ts`, keyed by `EXCHANGE_ENCRYPTION_KEY` (64 hex characters). Production refuses to store credentials without it. | AES-256 keeps about 128-bit security against Grover search. No change needed. |
| Exchange API request signing | HMAC-SHA-256 and HMAC-SHA-512 over each request, as the exchanges' REST APIs require. | Symmetric MACs keep their strength against quantum attack. No change needed. |
| Random secrets | API keys (about 190 bits) and unsubscribe tokens (256 bits) come from `crypto.getRandomValues` through `src/lib/secure-random.ts`. | A CSPRNG with at least 128 bits of entropy is unaffected by quantum computers. |

Dates that apply: NIST IR 8547 (final, October 2026) deprecates quantum-vulnerable signatures and key establishment (RSA, ECDSA, EdDSA, ECDH) after 2030 and disallows them after 2035, and disallows 112-bit symmetric ciphers in 2030. CNSA 2.0 requires quantum-resistant algorithms in new US National Security System acquisitions from 2027-01-01. AES-256 and SHA-256 or stronger keep their security margin against quantum search.

Report a weakness in this section the same way as any other vulnerability. To re-run the scan: `node scripts/pq-scan.mjs <path-to-this-repo>` from [nirholas/three.ws](https://github.com/nirholas/three.ws).
<!-- pq-crypto:end -->
