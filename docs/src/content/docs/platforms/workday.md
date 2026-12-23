---
title: Workday
description: How Workday's ATS parses and evaluates resumes, and how to optimize for it.
---

**Workday** is used by 37.1% of Fortune 500 companies, making it the most prevalent enterprise ATS in the world.

## Key Facts

| Attribute        | Value                                       |
| ---------------- | ------------------------------------------- |
| Vendor           | Workday Inc.                                |
| Market Share     | 37.1% Fortune 500                           |
| Parser           | Proprietary + HiredScore AI (acquired 2024) |
| Keyword Strategy | Exact match + semantic (HiredScore)         |
| Strictness       | High                                        |
| Auto-Reject      | Via knockout questions                      |

## Parsing Behavior

Workday's parser is notoriously strict:

- **Headers and footers are skipped.** Don't put important info (name, contact) only in the header.
- **Tables and columns break parsing.** Stick to single-column, linear layouts.
- **Standard section headings required.** Use "Experience," "Education," "Skills" exactly.
- **DOCX slightly preferred** over PDF for parsing reliability.
- **Graphics, charts, and images are completely ignored.**

## Scoring Weights

Workday's scoring emphasizes keyword matching and formatting compliance:

| Dimension            | Weight | Why                                              |
| -------------------- | ------ | ------------------------------------------------ |
| Formatting           | 25%    | Strict parser means formatting issues are costly |
| Keyword Match        | 30%    | Primary ranking factor                           |
| Section Completeness | 15%    | Expects standard sections                        |
| Experience Relevance | 15%    | Quantified achievements valued                   |
| Education            | 10%    | Degree verification                              |
| Quantification       | 5%     | Share of bullets with measurable results         |

These are the weights of the rule-based fallback engine. AI scoring weighs the same areas without fixed percentages. See [Scoring Methodology](/docs/scoring/methodology/).

## Tips for Workday

1. **Use a single-column layout** with no tables, text boxes, or columns
2. **Put your name and contact info in the body**, not the header/footer
3. **Use standard section headings** ("Professional Experience," not "Where I've Worked")
4. **Mirror exact keywords** from the job posting
5. **Quantify achievements** ("Increased revenue by 23%" not "Improved revenue")
6. **Avoid creative formatting** like icons, progress bars, or skill charts
