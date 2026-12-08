# Release checklist

[TOC]

## What changed

The parser is ==twice as fast== on long files, and long files open at once.[^1]
Water is H~2~O, and the area of a circle is πr^2^.

> Ship small, ship often. The changelog writes itself.

## Before you tag

- [x] Tests pass on all three platforms
- [x] Version bumped in one place
- [ ] Release notes written

## The fix

```rust
pub fn credits() -> String {
    let version = env!("CARGO_PKG_VERSION");
    format!("MarkTheCrab {version}")
}
```

[^1]: Measured on a 40,000 line changelog.
