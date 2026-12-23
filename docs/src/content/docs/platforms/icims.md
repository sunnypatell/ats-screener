---
title: iCIMS
description: How iCIMS evaluates resumes using its Role Fit AI and HireAbility ALEX parser.
---

**iCIMS** is the #1 ATS globally by market share. It uses sophisticated ML-based matching with its Role Fit AI, powered by the HireAbility ALEX parser.

## Key Facts

| Attribute        | Value                                |
| ---------------- | ------------------------------------ |
| Vendor           | iCIMS                                |
| Market Share     | #1 ATS globally                      |
| Parser           | HireAbility ALEX (grammar-based NLP) |
| Keyword Strategy | Semantic (ML-based)                  |
| Strictness       | Medium                               |
| Auto-Reject      | No (Role Fit AI is advisory)         |

## Parsing Behavior

iCIMS uses one of the most advanced parsing engines available:

- **HireAbility ALEX** uses grammar-based NLP for high accuracy field extraction.
- **Most forgiving parser** of all 6 platforms. Handles tables, columns, and creative layouts reasonably well.
- **Semantic understanding.** "Managed a team" can match "Leadership experience."
- **Role Fit AI** provides a score, but it's advisory. Recruiters make final decisions.

## Scoring Weights

iCIMS balances keywords with experience quality:

| Dimension            | Weight | Why                                      |
| -------------------- | ------ | ---------------------------------------- |
| Formatting           | 15%    | ALEX parser handles most formats         |
| Keyword Match        | 30%    | Semantic matching is lenient             |
| Section Completeness | 15%    | Standard sections expected               |
| Experience Relevance | 20%    | Role Fit AI heavily weighs this          |
| Education            | 10%    | Degree matching with NLP                 |
| Quantification       | 10%    | Share of bullets with measurable results |

These are the weights of the rule-based fallback engine. AI scoring weighs the same areas without fixed percentages. See [Scoring Methodology](/docs/scoring/methodology/).

## Tips for iCIMS

1. **Focus on content quality** over formatting tricks. The parser handles most layouts.
2. **Use natural language** for achievements. The semantic matcher understands context.
3. **Quantify results** with specific metrics. Role Fit AI values measurable impact.
4. **Include skills in context**, not just in a skills section. "Built REST APIs with Node.js" > a bullet that just says "Node.js"
5. **Don't stress about exact keyword matching.** iCIMS understands synonyms and related terms.
