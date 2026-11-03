package auth

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
)

// NewToken returns a URL-safe random token with 256 bits of entropy, for
// session cookies, invitation links and password reset links.
func NewToken() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b) // crypto/rand.Read never fails on supported platforms
	return base64.RawURLEncoding.EncodeToString(b)
}

// HashToken is what the database stores for any secret token: SHA-256 of the raw value.
// Tokens are random and high-entropy, so a plain hash is enough (no salt or KDF needed).
func HashToken(token string) []byte {
	sum := sha256.Sum256([]byte(token))
	return sum[:]
}

// APIKeyPrefix starts every SDK key so it is recognisable in configs and secret scanners.
const APIKeyPrefix = "dp_live_"

// NewAPIKey returns a new SDK key and the short prefix shown in the UI.
func NewAPIKey() (key, display string) {
	b := make([]byte, 24)
	_, _ = rand.Read(b)
	key = APIKeyPrefix + hex.EncodeToString(b)
	return key, key[:len(APIKeyPrefix)+6] + "…"
}
