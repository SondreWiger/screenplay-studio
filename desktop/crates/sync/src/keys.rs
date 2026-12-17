//! Fractional sort keys for script elements. Byte-for-byte the same algorithm
//! as `src/lib/sync/keys.ts`, `SortKeys.swift` and `SortKeys.kt`; the tests pin
//! all four to `docs/sync-vectors.json`.
//!
//! Digits are 0-9A-Za-z, which is already ASCII order. A key never ends in '0',
//! so there is always room between two keys.

pub const DIGITS: &[u8; 62] = b"0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const BASE: usize = 62;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum KeyError {
    Invalid(String),
    OutOfOrder(String, String),
}

impl std::fmt::Display for KeyError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            KeyError::Invalid(k) => write!(f, "invalid sort key \"{k}\""),
            KeyError::OutOfOrder(a, b) => write!(f, "sort keys out of order: \"{a}\" >= \"{b}\""),
        }
    }
}

impl std::error::Error for KeyError {}

fn digit(c: u8) -> usize {
    DIGITS.iter().position(|&d| d == c).expect("validated key")
}

pub fn is_valid_key(k: &str) -> bool {
    !k.is_empty() && !k.ends_with('0') && k.bytes().all(|c| c.is_ascii_alphanumeric())
}

/// Byte order, matching Postgres `COLLATE "C"`.
pub fn compare_keys(a: &str, b: &str) -> std::cmp::Ordering {
    a.as_bytes().cmp(b.as_bytes())
}

fn midpoint(a: &[u8], b: Option<&[u8]>) -> Vec<u8> {
    if let Some(b) = b {
        let mut n = 0;
        while n < b.len() && a.get(n).copied().unwrap_or(b'0') == b[n] {
            n += 1;
        }
        if n > 0 {
            let mut out = b[..n].to_vec();
            out.extend(midpoint(a.get(n..).unwrap_or(&[]), Some(&b[n..])));
            return out;
        }
    }
    let da = a.first().map(|&c| digit(c)).unwrap_or(0);
    let db = b.and_then(|b| b.first()).map(|&c| digit(c)).unwrap_or(BASE);
    if db > da + 1 {
        // JS Math.round: halves round up.
        return vec![DIGITS[(da + db + 1) / 2]];
    }
    if let Some(b) = b {
        if b.len() > 1 {
            return b[..1].to_vec();
        }
    }
    let mut out = vec![DIGITS[da]];
    out.extend(midpoint(a.get(1..).unwrap_or(&[]), None));
    out
}

/// A key strictly between `a` and `b`. `None` is the start or end of the script.
pub fn key_between(a: Option<&str>, b: Option<&str>) -> Result<String, KeyError> {
    if let Some(a) = a {
        if !is_valid_key(a) {
            return Err(KeyError::Invalid(a.into()));
        }
    }
    if let Some(b) = b {
        if !is_valid_key(b) {
            return Err(KeyError::Invalid(b.into()));
        }
    }
    if let (Some(a), Some(b)) = (a, b) {
        if a.as_bytes() >= b.as_bytes() {
            return Err(KeyError::OutOfOrder(a.into(), b.into()));
        }
    }
    let out = midpoint(a.unwrap_or("").as_bytes(), b.map(str::as_bytes));
    Ok(String::from_utf8(out).expect("ascii"))
}

/// `n` keys, in order, strictly between `a` and `b`.
pub fn keys_between(a: Option<&str>, b: Option<&str>, n: usize) -> Result<Vec<String>, KeyError> {
    if n == 0 {
        return Ok(vec![]);
    }
    let mid = key_between(a, b)?;
    if n == 1 {
        return Ok(vec![mid]);
    }
    let left = (n - 1) / 2;
    let mut out = keys_between(a, Some(&mid), left)?;
    out.push(mid.clone());
    out.extend(keys_between(Some(&mid), b, n - 1 - left)?);
    Ok(out)
}

/// The key for a legacy `sort_order` (the old editor's double). Six digits for
/// the whole part, four for the fraction. Same as `sps_legacy_sort_key()` in SQL.
pub fn legacy_sort_key(sort_order: f64) -> String {
    let x = if sort_order.is_finite() { sort_order } else { 0.0 };
    let mut n = x.floor() + (BASE as f64).powi(5);
    let mut f = x - x.floor();
    if n < 1.0 {
        n = 1.0;
        f = 0.0;
    }
    let mut n = n as u64;
    let mut whole = Vec::with_capacity(6);
    for _ in 0..6 {
        whole.push(DIGITS[(n % BASE as u64) as usize]);
        n /= BASE as u64;
    }
    whole.reverse();
    let mut s = whole;
    for _ in 0..4 {
        f *= BASE as f64;
        let d = f.floor();
        s.push(DIGITS[d as usize]);
        f -= d;
    }
    while s.last() == Some(&b'0') {
        s.pop();
    }
    if s.is_empty() {
        return "1".into();
    }
    String::from_utf8(s).expect("ascii")
}
