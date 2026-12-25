//! git's ignore pattern matching, for one pattern against one repository relative path.

/// One `.gitignore` rule, ready to match.
#[derive(Debug)]
pub struct Pattern {
    pub negated: bool,
    dir_only: bool,
    /// Holds a slash, so it matches from the root rather than against the file name alone.
    anchored: bool,
    segments: Vec<Vec<char>>,
}

impl Pattern {
    /// `None` for blank lines and comments.
    pub fn parse(line: &str, ignore_case: bool) -> Option<Self> {
        let mut body = line.trim_end_matches(['\n', '\r']);
        if body.starts_with('#') {
            return None;
        }
        // Trailing spaces don't count unless a backslash keeps them.
        while body.ends_with(' ') && !body.ends_with("\\ ") {
            body = &body[..body.len() - 1];
        }
        let negated = body.starts_with('!');
        if negated {
            body = &body[1..];
        }
        let dir_only = body.ends_with('/');
        if dir_only {
            body = &body[..body.len() - 1];
        }
        let anchored = body.contains('/');
        body = body.strip_prefix('/').unwrap_or(body);
        if body.is_empty() {
            return None;
        }
        Some(Self {
            negated,
            dir_only,
            anchored,
            segments: body
                .split('/')
                .map(|segment| fold(segment, ignore_case))
                .collect(),
        })
    }

    /// `parts` are the path's components, already passed through `fold`.
    pub fn matches(&self, parts: &[Vec<char>], is_dir: bool) -> bool {
        if self.dir_only && !is_dir {
            return false;
        }
        if !self.anchored {
            return parts
                .last()
                .is_some_and(|name| glob(&self.segments[0], name));
        }
        match_segments(&self.segments, parts)
    }
}

pub fn fold(text: &str, ignore_case: bool) -> Vec<char> {
    if ignore_case {
        return text.chars().map(|c| c.to_ascii_lowercase()).collect();
    }
    text.chars().collect()
}

fn match_segments(pattern: &[Vec<char>], parts: &[Vec<char>]) -> bool {
    let Some((first, rest)) = pattern.split_first() else {
        return parts.is_empty();
    };
    if first.as_slice() == ['*', '*'] {
        // At the end it means "everything inside", elsewhere "any number of directories".
        if rest.is_empty() {
            return !parts.is_empty();
        }
        return (0..=parts.len()).any(|skip| match_segments(rest, &parts[skip..]));
    }
    parts
        .split_first()
        .is_some_and(|(part, others)| glob(first, part) && match_segments(rest, others))
}

/// Matches a `[...]` class starting after the `[`. Returns whether it matched and the pattern
/// left after the closing bracket, or `None` when the class is never closed.
fn class(pattern: &[char], c: char) -> Option<(bool, &[char])> {
    let negated = matches!(pattern.first(), Some('!' | '^'));
    let mut i = usize::from(negated);
    let mut found = false;
    let mut first = true;
    while i < pattern.len() {
        if pattern[i] == ']' && !first {
            return Some((found != negated, &pattern[i + 1..]));
        }
        first = false;
        if pattern[i] == '\\' && i + 1 < pattern.len() {
            i += 1;
        }
        let low = pattern[i];
        if pattern.get(i + 1) == Some(&'-') && pattern.get(i + 2).is_some_and(|&h| h != ']') {
            found |= (low..=pattern[i + 2]).contains(&c);
            i += 3;
        } else {
            found |= low == c;
            i += 1;
        }
    }
    None
}

/// Wildcards within one path component. Backtracks to the last `*` only, so it stays linear for
/// ordinary patterns.
fn glob(pattern: &[char], name: &[char]) -> bool {
    let mut rest = pattern;
    let mut at = 0;
    let mut star: Option<(&[char], usize)> = None;
    while at < name.len() {
        let c = name[at];
        let step = match rest.split_first() {
            Some(('*', after)) => {
                star = Some((after, at));
                rest = after;
                continue;
            }
            Some(('?', after)) => Some(after),
            Some(('[', after)) => {
                class(after, c).and_then(|(hit, remaining)| hit.then_some(remaining))
            }
            Some(('\\', after)) => after
                .split_first()
                .and_then(|(&literal, remaining)| (literal == c).then_some(remaining)),
            Some((&literal, after)) => (literal == c).then_some(after),
            None => None,
        };
        if let Some(next) = step {
            rest = next;
            at += 1;
        } else if let Some((after_star, matched_to)) = star {
            rest = after_star;
            at = matched_to + 1;
            star = Some((after_star, at));
        } else {
            return false;
        }
    }
    rest.iter().all(|&c| c == '*')
}

#[cfg(test)]
mod tests {
    use super::*;

    fn matches(pattern: &str, path: &str) -> bool {
        let is_dir = path.ends_with('/');
        let parts: Vec<Vec<char>> = path
            .trim_end_matches('/')
            .split('/')
            .map(|p| fold(p, false))
            .collect();
        Pattern::parse(pattern, false)
            .unwrap()
            .matches(&parts, is_dir)
    }

    #[test]
    fn follows_gitignore_rules() {
        let cases = [
            ("*.log", "a/b/x.log", true),
            ("*.log", "x.logs", false),
            ("/build", "build", true),
            ("/build", "a/build", false),
            ("build/", "build", false),
            ("build/", "a/build/", true),
            ("doc/*.txt", "doc/a.txt", true),
            ("doc/*.txt", "doc/x/a.txt", false),
            ("**/foo", "foo", true),
            ("a/**/b", "a/b", true),
            ("a/**/b", "a/x/y/b", true),
            ("abc/**", "abc", false),
            ("abc/**", "abc/x/y", true),
            ("file?.[ch]", "file1.c", true),
            ("file[!0-9]", "file1", false),
            ("a*b*c", "aXbYbZc", true),
            ("\\#tag", "#tag", true),
            ("name   ", "name", true),
            ("{a}", "{a}", true),
            ("[open", "[open", false),
        ];
        for (pattern, path, expected) in cases {
            assert_eq!(matches(pattern, path), expected, "{pattern} vs {path}");
        }
    }

    #[test]
    fn skips_comments_and_blanks() {
        assert!(Pattern::parse("# x", false).is_none());
        assert!(Pattern::parse("   ", false).is_none());
        assert!(Pattern::parse("!keep", false).unwrap().negated);
    }
}
