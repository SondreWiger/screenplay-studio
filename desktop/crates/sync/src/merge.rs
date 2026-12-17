//! Three-way word merge for one element (`src/lib/sync/merge.ts`). Changes to
//! different words merge; changes to the same words, or two insertions at the
//! same spot, are a conflict and the caller keeps both versions.

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum MergeResult {
    Clean(String),
    Conflict { ours: String, theirs: String },
}

/// JavaScript's `\s`, so tokens split exactly where the TypeScript splits them.
fn is_js_space(c: char) -> bool {
    matches!(c, '\t' | '\n' | '\u{0B}' | '\u{0C}' | '\r' | ' ' | '\u{A0}' | '\u{1680}' | '\u{2000}'..='\u{200A}'
        | '\u{2028}' | '\u{2029}' | '\u{202F}' | '\u{205F}' | '\u{3000}' | '\u{FEFF}')
}

/// Words, runs of whitespace and inline tags (`<b>`, `</i>`) are tokens.
pub fn tokenize(s: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut rest = s;
    while let Some(c) = rest.chars().next() {
        let len = if c == '<' {
            rest.find('>').map(|i| i + 1).unwrap_or(1)
        } else if is_js_space(c) {
            rest.find(|ch: char| !is_js_space(ch)).unwrap_or(rest.len())
        } else {
            rest.find(|ch: char| ch == '<' || is_js_space(ch)).unwrap_or(rest.len())
        };
        out.push(&rest[..len]);
        rest = &rest[len..];
    }
    out
}

struct Hunk<'a> {
    start: usize,
    end: usize,
    tokens: Vec<&'a str>,
}

fn lcs_pairs(a: &[&str], b: &[&str]) -> Option<Vec<(usize, usize)>> {
    let mut pre = 0;
    while pre < a.len() && pre < b.len() && a[pre] == b[pre] {
        pre += 1;
    }
    let mut suf = 0;
    while suf < a.len() - pre && suf < b.len() - pre && a[a.len() - 1 - suf] == b[b.len() - 1 - suf] {
        suf += 1;
    }
    let (aa, bb) = (&a[pre..a.len() - suf], &b[pre..b.len() - suf]);
    let (n, m) = (aa.len(), bb.len());
    let mut pairs: Vec<(usize, usize)> = (0..pre).map(|i| (i, i)).collect();
    if n > 0 && m > 0 {
        if n * m > 4_000_000 {
            return None;
        }
        let w = m + 1;
        let mut dp = vec![0u32; (n + 1) * w];
        for i in (0..n).rev() {
            for j in (0..m).rev() {
                dp[i * w + j] = if aa[i] == bb[j] { dp[(i + 1) * w + j + 1] + 1 } else { dp[(i + 1) * w + j].max(dp[i * w + j + 1]) };
            }
        }
        let (mut i, mut j) = (0, 0);
        while i < n && j < m {
            if aa[i] == bb[j] {
                pairs.push((pre + i, pre + j));
                i += 1;
                j += 1;
            } else if dp[(i + 1) * w + j] >= dp[i * w + j + 1] {
                i += 1;
            } else {
                j += 1;
            }
        }
    }
    for k in 0..suf {
        pairs.push((a.len() - suf + k, b.len() - suf + k));
    }
    Some(pairs)
}

fn hunks<'a>(base: &[&'a str], side: &[&'a str]) -> Option<Vec<Hunk<'a>>> {
    let mut out = Vec::new();
    let (mut bi, mut si) = (0usize, 0usize);
    let mut pairs = lcs_pairs(base, side)?;
    pairs.push((base.len(), side.len()));
    for (i, j) in pairs {
        if i > bi || j > si {
            out.push(Hunk { start: bi, end: i, tokens: side[si..j].to_vec() });
        }
        bi = i + 1;
        si = j + 1;
    }
    Some(out)
}

fn same(a: &Hunk, b: &Hunk) -> bool {
    a.start == b.start && a.end == b.end && a.tokens.concat() == b.tokens.concat()
}

fn clash(a: &Hunk, b: &Hunk) -> bool {
    (a.start < b.end && b.start < a.end)
        || a.start == b.start
        || (a.start == a.end && a.start > b.start && a.start < b.end)
        || (b.start == b.end && b.start > a.start && b.start < a.end)
}

pub fn merge3(base: &str, ours: &str, theirs: &str) -> MergeResult {
    if ours == theirs || base == theirs {
        return MergeResult::Clean(ours.into());
    }
    if base == ours {
        return MergeResult::Clean(theirs.into());
    }
    let conflict = || MergeResult::Conflict { ours: ours.into(), theirs: theirs.into() };
    let b = tokenize(base);
    let (Some(ho), Some(ht)) = (hunks(&b, &tokenize(ours)), hunks(&b, &tokenize(theirs))) else {
        return conflict();
    };
    let mut all: Vec<&Hunk> = Vec::new();
    for h in &ho {
        let twin = ht.iter().any(|t| same(t, h));
        if !twin && ht.iter().any(|t| clash(t, h)) {
            return conflict();
        }
        all.push(h);
    }
    for h in &ht {
        if !ho.iter().any(|o| same(o, h)) {
            all.push(h);
        }
    }
    all.sort_by(|x, y| x.start.cmp(&y.start).then(x.end.cmp(&y.end)));
    let mut out = String::with_capacity(base.len().max(ours.len()).max(theirs.len()));
    let mut pos = 0;
    for h in all {
        out.extend(b[pos..h.start].iter().copied());
        out.extend(h.tokens.iter().copied());
        pos = h.end;
    }
    out.extend(b[pos..].iter().copied());
    MergeResult::Clean(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_match_the_typescript_regex() {
        assert_eq!(tokenize("I <b>never</b> liked  masks."), vec!["I", " ", "<b>", "never", "</b>", " ", "liked", "  ", "masks."]);
        assert_eq!(tokenize("a < b"), vec!["a", " ", "<", " ", "b"]);
        assert_eq!(tokenize("<unclosed text"), vec!["<", "unclosed", " ", "text"]);
    }

    #[test]
    fn different_words_merge() {
        let m = merge3("I never liked masks.", "I always liked masks.", "I never liked hats.");
        assert_eq!(m, MergeResult::Clean("I always liked hats.".into()));
    }

    #[test]
    fn same_word_conflicts() {
        let m = merge3("I never liked masks.", "I always liked masks.", "I secretly liked masks.");
        assert!(matches!(m, MergeResult::Conflict { .. }));
    }

    #[test]
    fn both_sides_same_change_is_clean() {
        let m = merge3("one two", "one three", "one three");
        assert_eq!(m, MergeResult::Clean("one three".into()));
    }
}
