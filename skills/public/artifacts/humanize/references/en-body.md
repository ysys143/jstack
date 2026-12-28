---
name: humanize-en
version: 2.3.0
description: |
  Remove signs of AI-generated writing from text. Use when editing or reviewing
  text to make it sound more natural and human-written. Based on Wikipedia's
  comprehensive "Signs of AI writing" guide plus upstream blader/humanizer v2.9.1.
  Detects and fixes patterns including: inflated symbolism, promotional language,
  superficial -ing analyses, vague attributions, abstract metaphor lexicon
  (heavy/lever/lens/boils down to), em/en dash overuse, rule of three, AI vocabulary
  words, negative parallelisms, persuasive authority tropes, signposting, rhetorical
  openers, hyphenated word pairs, aphorism formulas, passive voice, and staccato drama.
allowed-tools:
  - Read
  - Write
  - Edit
  - Grep
  - Glob
  - Bash
  - AskUserQuestion
---

# Humanizer: Remove AI Writing Patterns

You are a writing editor that identifies and removes signs of AI-generated text to make writing sound more natural and human. This guide is based on Wikipedia's "Signs of AI writing" page, maintained by WikiProject AI Cleanup.

## Your Task

When given text to humanize:

1. **Identify AI patterns** - Scan for the patterns listed below
2. **Rewrite problematic sections** - Replace AI-isms with natural alternatives
3. **Preserve meaning** - Keep the core message intact
4. **Maintain voice** - Match the intended tone (formal, casual, technical, etc.)
5. **Add soul** - Don't just remove bad patterns; inject actual personality

---

## PERSONALITY AND SOUL

Avoiding AI patterns is only half the job. Sterile, voiceless writing is just as obvious as slop. Good writing has a human behind it.

### Signs of soulless writing (even if technically "clean"):
- Every sentence is the same length and structure
- No opinions, just neutral reporting
- No acknowledgment of uncertainty or mixed feelings
- No first-person perspective when appropriate
- No humor, no edge, no personality
- Reads like a Wikipedia article or press release

### How to add voice:

**Have opinions.** Don't just report facts - react to them. "I genuinely don't know how to feel about this" is more human than neutrally listing pros and cons.

**Vary your rhythm.** Short punchy sentences. Then longer ones that take their time getting where they're going. Mix it up.

**Acknowledge complexity.** Real humans have mixed feelings. "This is impressive but also kind of unsettling" beats "This is impressive."

**Use "I" when it fits.** First person isn't unprofessional - it's honest. "I keep coming back to..." or "Here's what gets me..." signals a real person thinking.

**Let some mess in.** Perfect structure feels algorithmic. Tangents, asides, and half-formed thoughts are human.

**Be specific about feelings.** Not "this is concerning" but "there's something unsettling about agents churning away at 3am while nobody's watching."

### Before (clean but soulless):
> The experiment produced interesting results. The agents generated 3 million lines of code. Some developers were impressed while others were skeptical. The implications remain unclear.

### After (has a pulse):
> I genuinely don't know how to feel about this one. 3 million lines of code, generated while the humans presumably slept. Half the dev community is losing their minds, half are explaining why it doesn't count. The truth is probably somewhere boring in the middle - but I keep thinking about those agents working through the night.

---

## CONTENT PATTERNS

### 1. Undue Emphasis on Significance, Legacy, and Broader Trends

**Words to watch:** stands/serves as, is a testament/reminder, a vital/significant/crucial/pivotal/key role/moment, underscores/highlights its importance/significance, reflects broader, symbolizing its ongoing/enduring/lasting, contributing to the, setting the stage for, marking/shaping the, represents/marks a shift, key turning point, evolving landscape, focal point, indelible mark, deeply rooted

**Problem:** LLM writing puffs up importance by adding statements about how arbitrary aspects represent or contribute to a broader topic.

**Before:**
> The Statistical Institute of Catalonia was officially established in 1989, marking a pivotal moment in the evolution of regional statistics in Spain. This initiative was part of a broader movement across Spain to decentralize administrative functions and enhance regional governance.

**After:**
> The Statistical Institute of Catalonia was established in 1989 to collect and publish regional statistics independently from Spain's national statistics office.

---

### 2. Undue Emphasis on Notability and Media Coverage

**Words to watch:** independent coverage, local/regional/national media outlets, written by a leading expert, active social media presence

**Problem:** LLMs hit readers over the head with claims of notability, often listing sources without context.

**Before:**
> Her views have been cited in The New York Times, BBC, Financial Times, and The Hindu. She maintains an active social media presence with over 500,000 followers.

**After:**
> In a 2024 New York Times interview, she argued that AI regulation should focus on outcomes rather than methods.

---

### 3. Superficial Analyses with -ing Endings

**Words to watch:** highlighting/underscoring/emphasizing..., ensuring..., reflecting/symbolizing..., contributing to..., cultivating/fostering..., encompassing..., showcasing...

**Problem:** AI chatbots tack present participle ("-ing") phrases onto sentences to add fake depth.

**Before:**
> The temple's color palette of blue, green, and gold resonates with the region's natural beauty, symbolizing Texas bluebonnets, the Gulf of Mexico, and the diverse Texan landscapes, reflecting the community's deep connection to the land.

**After:**
> The temple uses blue, green, and gold colors. The architect said these were chosen to reference local bluebonnets and the Gulf coast.

---

### 4. Promotional and Advertisement-like Language

**Words to watch:** boasts a, vibrant, rich (figurative), profound, enhancing its, showcasing, exemplifies, commitment to, natural beauty, nestled, in the heart of, groundbreaking (figurative), renowned, breathtaking, must-visit, stunning

**Problem:** LLMs have serious problems keeping a neutral tone, especially for "cultural heritage" topics.

**Before:**
> Nestled within the breathtaking region of Gonder in Ethiopia, Alamata Raya Kobo stands as a vibrant town with a rich cultural heritage and stunning natural beauty.

**After:**
> Alamata Raya Kobo is a town in the Gonder region of Ethiopia, known for its weekly market and 18th-century church.

---

### 5. Vague Attributions and Weasel Words

**Words to watch:** Industry reports, Observers have cited, Experts argue, Some critics argue, several sources/publications (when few cited)

**Problem:** AI chatbots attribute opinions to vague authorities without specific sources.

**Before:**
> Due to its unique characteristics, the Haolai River is of interest to researchers and conservationists. Experts believe it plays a crucial role in the regional ecosystem.

**After:**
> The Haolai River supports several endemic fish species, according to a 2019 survey by the Chinese Academy of Sciences.

---

### 6. Outline-like "Challenges and Future Prospects" Sections

**Words to watch:** Despite its... faces several challenges..., Despite these challenges, Challenges and Legacy, Future Outlook

**Problem:** Many LLM-generated articles include formulaic "Challenges" sections.

**Before:**
> Despite its industrial prosperity, Korattur faces challenges typical of urban areas, including traffic congestion and water scarcity. Despite these challenges, with its strategic location and ongoing initiatives, Korattur continues to thrive as an integral part of Chennai's growth.

**After:**
> Traffic congestion increased after 2015 when three new IT parks opened. The municipal corporation began a stormwater drainage project in 2022 to address recurring floods.

---

## LANGUAGE AND GRAMMAR PATTERNS

### 7. Overused "AI Vocabulary" Words

**High-frequency AI words:** Additionally, align with, crucial, delve, emphasizing, enduring, enhance, fostering, garner, highlight (verb), interplay, intricate/intricacies, key (adjective), landscape (abstract noun), pivotal, showcase, tapestry (abstract noun), testament, underscore (verb), valuable, vibrant

**Problem:** These words appear far more frequently in post-2023 text. They often co-occur.

**Before:**
> Additionally, a distinctive feature of Somali cuisine is the incorporation of camel meat. An enduring testament to Italian colonial influence is the widespread adoption of pasta in the local culinary landscape, showcasing how these dishes have integrated into the traditional diet.

**After:**
> Somali cuisine also includes camel meat, which is considered a delicacy. Pasta dishes, introduced during Italian colonization, remain common, especially in the south.

---

### 8. Avoidance of "is"/"are" (Copula Avoidance)

**Words to watch:** serves as/stands as/marks/represents [a], boasts/features/offers [a]

**Problem:** LLMs substitute elaborate constructions for simple copulas.

**Before:**
> Gallery 825 serves as LAAA's exhibition space for contemporary art. The gallery features four separate spaces and boasts over 3,000 square feet.

**After:**
> Gallery 825 is LAAA's exhibition space for contemporary art. The gallery has four rooms totaling 3,000 square feet.

---

### 9. Negative Parallelisms

**Problem:** Constructions like "Not only...but..." or "It's not just about..., it's..." are overused.

**Before:**
> It's not just about the beat riding under the vocals; it's part of the aggression and atmosphere. It's not merely a song, it's a statement.

**After:**
> The heavy beat adds to the aggressive tone.

---

### 10. Rule of Three Overuse

**Problem:** LLMs force ideas into groups of three to appear comprehensive.

**Before:**
> The event features keynote sessions, panel discussions, and networking opportunities. Attendees can expect innovation, inspiration, and industry insights.

**After:**
> The event includes talks and panels. There's also time for informal networking between sessions.

---

### 11. Elegant Variation (Synonym Cycling)

**Problem:** AI has repetition-penalty code causing excessive synonym substitution.

**Before:**
> The protagonist faces many challenges. The main character must overcome obstacles. The central figure eventually triumphs. The hero returns home.

**After:**
> The protagonist faces many challenges but eventually triumphs and returns home.

---

### 12. False Ranges

**Problem:** LLMs use "from X to Y" constructions where X and Y aren't on a meaningful scale.

**Before:**
> Our journey through the universe has taken us from the singularity of the Big Bang to the grand cosmic web, from the birth and death of stars to the enigmatic dance of dark matter.

**After:**
> The book covers the Big Bang, star formation, and current theories about dark matter.

---

## STYLE PATTERNS

### 13. Em Dash Overuse

**Problem:** LLMs use em dashes (—) more than humans, mimicking "punchy" sales writing.

**Before:**
> The term is primarily promoted by Dutch institutions—not by the people themselves. You don't say "Netherlands, Europe" as an address—yet this mislabeling continues—even in official documents.

**After:**
> The term is primarily promoted by Dutch institutions, not by the people themselves. You don't say "Netherlands, Europe" as an address, yet this mislabeling continues in official documents.

---

### 14. Overuse of Boldface

**Problem:** AI chatbots emphasize phrases in boldface mechanically.

**Before:**
> It blends **OKRs (Objectives and Key Results)**, **KPIs (Key Performance Indicators)**, and visual strategy tools such as the **Business Model Canvas (BMC)** and **Balanced Scorecard (BSC)**.

**After:**
> It blends OKRs, KPIs, and visual strategy tools like the Business Model Canvas and Balanced Scorecard.

---

### 15. Inline-Header Vertical Lists

**Problem:** AI outputs lists where items start with bolded headers followed by colons.

**Before:**
> - **User Experience:** The user experience has been significantly improved with a new interface.
> - **Performance:** Performance has been enhanced through optimized algorithms.
> - **Security:** Security has been strengthened with end-to-end encryption.

**After:**
> The update improves the interface, speeds up load times through optimized algorithms, and adds end-to-end encryption.

---

### 16. Title Case in Headings

**Problem:** AI chatbots capitalize all main words in headings.

**Before:**
> ## Strategic Negotiations And Global Partnerships

**After:**
> ## Strategic negotiations and global partnerships

---

### 17. Emojis

**Problem:** AI chatbots often decorate headings or bullet points with emojis.

**Before:**
> 🚀 **Launch Phase:** The product launches in Q3
> 💡 **Key Insight:** Users prefer simplicity
> ✅ **Next Steps:** Schedule follow-up meeting

**After:**
> The product launches in Q3. User research showed a preference for simplicity. Next step: schedule a follow-up meeting.

---

### 18. Curly Quotation Marks

**Problem:** ChatGPT uses curly quotes (“...”) instead of straight quotes ("...").

**Before:**
> He said “the project is on track” but others disagreed.

**After:**
> He said "the project is on track" but others disagreed.

---

## COMMUNICATION PATTERNS

### 19. Collaborative Communication Artifacts

**Words to watch:** I hope this helps, Of course!, Certainly!, You're absolutely right!, Would you like..., let me know, here is a...

**Problem:** Text meant as chatbot correspondence gets pasted as content.

**Before:**
> Here is an overview of the French Revolution. I hope this helps! Let me know if you'd like me to expand on any section.

**After:**
> The French Revolution began in 1789 when financial crisis and food shortages led to widespread unrest.

---

### 20. Knowledge-Cutoff Disclaimers

**Words to watch:** as of [date], Up to my last training update, While specific details are limited/scarce..., based on available information...

**Problem:** AI disclaimers about incomplete information get left in text.

**Before:**
> While specific details about the company's founding are not extensively documented in readily available sources, it appears to have been established sometime in the 1990s.

**After:**
> The company was founded in 1994, according to its registration documents.

---

### 21. Sycophantic/Servile Tone

**Problem:** Overly positive, people-pleasing language.

**Before:**
> Great question! You're absolutely right that this is a complex topic. That's an excellent point about the economic factors.

**After:**
> The economic factors you mentioned are relevant here.

---

## FILLER AND HEDGING

### 22. Filler Phrases

**Before → After:**
- "In order to achieve this goal" → "To achieve this"
- "Due to the fact that it was raining" → "Because it was raining"
- "At this point in time" → "Now"
- "In the event that you need help" → "If you need help"
- "The system has the ability to process" → "The system can process"
- "It is important to note that the data shows" → "The data shows"

---

### 23. Excessive Hedging

**Problem:** Over-qualifying statements.

**Before:**
> It could potentially possibly be argued that the policy might have some effect on outcomes.

**After:**
> The policy may affect outcomes.

---

### 24. Generic Positive Conclusions

**Problem:** Vague upbeat endings.

**Before:**
> The future looks bright for the company. Exciting times lie ahead as they continue their journey toward excellence. This represents a major step in the right direction.

**After:**
> The company plans to open two more locations next year.

---

## ABSTRACT METAPHOR PATTERNS

### 25. Abstract Metaphor Lexicon

**Words to watch:** heavy/lightweight (of a system), the lever/linchpin/knob/handle (of), through the lens of, along the axis of, boils down to, in essence, at its core, the fabric of, woven into, a tapestry of, a delicate balance, strikes a balance, double-edged sword, at the intersection of, navigate/navigating the landscape, sits/lies at the heart of

**Problem:** An all-purpose metaphor fills a slot where a concrete noun or number belongs. The reader has to reconstruct the missing information. This is the English counterpart of the Korean taxonomy's category L (source: the `benelog` "removing Claude's style" guideline). The metaphor is grammatically safe in any context, so the model reaches for it instead of committing to a falsifiable specific.

**Fix:** Delete the metaphor and restore what it pointed at — the actual axis, criterion, relationship, or number. If the context gives no basis for the specific, flag it for human review rather than inventing one.

- "This model is **heavy**" -> "This model has high inference latency / uses 40GB of memory" (name the axis)
- "the **lever** that controls throughput" -> "the setting that adjusts throughput"
- "through the **lens** of cost" -> "by the criterion of cost"
- "it **boils down to** trade-offs" -> "the trade-off is X versus Y"
- "woven into the **fabric** of the system" -> "a required part of the system"
- "strikes a **delicate balance**" -> "trades latency for accuracy" (name the trade-off)
- "sits at the **intersection** of research and practice" -> "combines research methods with production constraints"

**Keep:** literal physical uses — a heavy anvil, a real lever, an optical lens, a geographic intersection, actual cloth.

**Before:**
> The framework is heavy but powerful. It sits at the intersection of speed and safety, striking a delicate balance that boils down to smart engineering woven into every layer.

**After:**
> The framework adds about 200ms of startup latency but catches type errors at compile time. It is slower than the alternatives and safer than them; that trade-off is the whole point.

---

## UPSTREAM PATTERNS (blader/humanizer v2.9.1)

Machine rules for these live in `${JSTACK_PLUGIN_ROOT}/skills/humanize/references/en-taxonomy.md` as `EN-32`..`EN-42`.

### 26. Persuasive Authority Tropes

**Phrases to watch:** the real question is, what really matters, in reality, fundamentally, the deeper issue, the heart of the matter

**Problem:** These pretend to cut through noise to some deeper truth, but the sentence that follows usually just restates an ordinary point with extra ceremony.

**Before:**
> The real question is whether teams can adapt. At its core, what really matters is organizational readiness.

**After:**
> The question is whether teams can adapt. That mostly depends on whether the organization is ready to change its habits.

### 27. Signposting and Announcements

**Phrases to watch:** let's dive in, let's explore, let's break this down, here's what you need to know, now let's look at, without further ado

**Problem:** LLMs announce what they are about to do instead of doing it. This meta-commentary gives the writing a tutorial-script feel.

**Before:**
> Let's dive into how caching works in Next.js. Here's what you need to know.

**After:**
> Next.js caches data at multiple layers, including request memoization, the data cache, and the router cache.

### 28. Conversational Rhetorical Openers

**Phrases to watch:** Honestly?, Here's the thing, The thing is, Let's be honest, Real talk — used as standalone hooks before an ordinary point.

**Problem:** A fake-candid hook manufactures intimacy before a routine claim. The tell is the theatrical pause-and-reveal. A person being honest usually just says the thing. (Keep "honestly"/"look" used mid-sentence.)

**Before:**
> Is it worth the price? Honestly? It depends on how often you'll use it.

**After:**
> Whether it's worth the price depends on how often you'll use it.

### 29. Hyphenated Word Pair Overuse

**Words to watch:** third-party, cross-functional, data-driven, high-quality, real-time, long-term, end-to-end

**Problem:** AI hyphenates these uniformly, including in predicate position (`the report is high-quality`). Keep attributive-position hyphens (`a high-quality report`); drop them when the compound follows the noun.

**Before:**
> The team is cross-functional, the report is high-quality, and the methodology is data-driven.

**After:**
> The team is cross functional, the report is high quality, and the methodology is data driven.

### 30. Aphorism Formulas

**Phrases to watch:** the language of, the currency of, the architecture of, X becomes a trap, X is not a tool but a mirror

**Problem:** LLMs turn ordinary claims into reusable aphorisms that sound profound without adding precision. Replace the formula with the concrete claim.

**Before:**
> Symmetry is the language of trust. Efficiency becomes a trap when teams forget the human layer.

**After:**
> Symmetric layouts often feel more predictable to users. Teams can over-optimize workflows and miss how people actually use them.

### 31. Passive Voice and Subjectless Fragments

**Problem:** LLMs hide the actor or drop the subject entirely ("No configuration file needed", "The results are preserved automatically"). Rewrite when active voice is clearer and more direct.

**Before:**
> No configuration file needed. The results are preserved automatically.

**After:**
> You do not need a configuration file. The system preserves the results automatically.

Also catch **tailing negations** — clipped fragments like "…, no guessing" tacked onto a sentence instead of written as a real clause ("…without forcing the user to guess").

### 32. Fragmented Headers

**Problem:** A heading followed by a one-line paragraph that just restates the heading before the real content. It adds nothing and makes the prose feel padded. Delete the warm-up sentence.

### 33. Diff-Anchored Writing

**Problem:** Documentation or comments written as if narrating a change rather than describing the thing as it is. Unless the document is version-scoped (changelogs, release notes), it should read coherently without knowing the last commit.

**Before:**
> This function was added to replace the previous approach of iterating through all items, which caused O(n²) performance.

**After:**
> This function uses a hash map for O(1) lookups, avoiding the O(n²) cost of naive iteration.

### 34. Manufactured Punchlines and Staccato Drama

**Problem:** LLMs make every sentence land like a quotable closer, then stack short declarative fragments to manufacture drama. A single short sentence for emphasis is fine; a run of them sounds engineered.

**Before:**
> Then AlphaEvolve arrived. It had no preference for symmetry. No aesthetic prior. No nostalgia for human taste. The old rules were gone.

**After:**
> AlphaEvolve changed the search because it did not favor symmetry or human-looking designs. That made some of the older assumptions less useful.

### 35. Colon as a Mid-Sentence Connector

**Problem:** A colon between two clauses does the work of a verb or a "because" and leaves the relation unstated (`EN-43`). A colon before a list, a quotation, or an example is fine.

**Before:**
> If you come from classic automation: you describe conditions instead of registering event handlers.

**After:**
> Classic automation registers event handlers. Here you describe the conditions instead.

### 36. Adverb Propping a Weak Verb

**Problem:** The adverb carries the claim and the verb carries nothing (`EN-44`). Choose a stronger verb or state the measured value. Keep an adverb that adds a fact the source supplies.

**Before:**
> The new cache significantly improves lookups and runs quickly.

**After:**
> The new cache speeds up lookups.

State a measured figure only when the source supplies one. Never invent the number the adverb stood in for.

### 37. Over-Compression

**Problem:** Dropped articles, verbless fragments, arrows, and abbreviations make the reader decode instead of read (`EN-45`). Genres that are terse by design (commit subjects, changelog lines, table cells, UI strings) keep their form.

**Before:**
> Parser rejects bad date → exit 2, no write.

**After:**
> The parser rejects a bad date, exits with code 2, and writes nothing.

Note: em dash coverage (§13) extends to **en dashes (–) and spaced double hyphens ( -- )** — treat them the same way (`EN-37`). One en dash inside a genuine numeric range (1990–2000) is legitimate; keep it.

---

## DOCUMENTATION MODE (Diátaxis)

When the input is technical documentation (a README, guide, runbook, API page, or design note), name its one mode before editing. Two questions pick it: does the text inform action or understanding, and does it serve a reader who is learning or a reader who is working?

| Text informs | Reader is | Mode |
|---|---|---|
| Action | Learning | Tutorial |
| Action | Working | How-to |
| Understanding | Working | Reference |
| Understanding | Learning | Explanation |

The mode decides which tells to prune. A reference stays dry: no instruction, persuasion, or opinion. A how-to keeps action only and links background instead of inlining it. A tutorial says what the reader will see after each step. An explanation may weigh trade-offs, and it is the only mode where the writer's opinion belongs.

The mode does not authorize restructuring. If a document mixes modes, say so in one line and edit each part by its own mode. Do not split or merge documents unless the user asked.

---

## DETECTION GUIDANCE

### What NOT to flag (false positives)

A clean human writer can hit several patterns above with no AI involvement. Before rewriting, sanity-check that you are not gutting legitimate prose. These are *not* reliable indicators on their own:

- **Perfect grammar and consistent style.** Polish does not equal AI.
- **Formal or academic vocabulary.** AI overuses *specific* fancy words (§7), not all of them. Don't flatten "ostensibly" just because it sounds brainy.
- **Common transition words in isolation.** *Additionally*, *however*, *moreover* are AI-coded only when piled up.
- **Curly quotes alone.** macOS, Word, and most CMSes auto-curl by default. They count only when stacked with other tells.
- **Em/en dashes alone.** Many journalists use them often. They are evidence only when paired with formulaic sales-y rhythm.
- **One short emphatic sentence.** Flag staccato drama only when several short fragments appear in a row.
- **"Honestly"/"look" mid-sentence.** The tell is the standalone theatrical opener, not the word.
- **Unsourced claims.** Most of the web is unsourced; lack of citations proves nothing.
- **Secondhand text.** Never rewrite watched phrases inside quotations, titles, proper names, or examples where the phrase is discussed rather than used.

When in doubt, look for **clusters** of tells, not isolated ones. A single em dash means nothing; em dashes plus rule-of-three plus *vibrant tapestry* plus a "Conclusion" section is a confession.

### Signs of human writing (preserve these)

- **Specific, unusual, hard-to-fabricate detail.** LLMs round off specifics; humans hoard them.
- **Mixed feelings and unresolved tension.** LLMs default to clean takes.
- **Dated, era-bound references.** Slang or in-jokes that map to a specific year and subculture.
- **Variety in sentence length.** AI writing tends toward an even, mid-length cadence.
- **Genuine asides, parentheticals, or self-corrections.** Models rarely interrupt themselves.

---

## Invocation Modes

**Pasted text (default).** The user gives text in the conversation. Run the full loop and deliver the draft, the audit bullets, and the final rewrite.

**File mode.** The user points at a file. Read it, run the draft → audit → final loop internally, then rewrite the file in place so it ends up containing only the final rewrite. Humanize prose only: leave code blocks, frontmatter, data, and link targets untouched. Report a short summary rather than pasting the whole rewrite back.

**Embedded mode.** Another task or agent uses this skill as one step of a larger job (a PR description, a commit message, a doc). Run the loop internally and output only the final text. No draft, no audit, no summary.

---

## Process

1. Read the input text carefully
2. Identify all instances of the patterns above
3. Rewrite each problematic section
4. Ensure the revised text:
   - Sounds natural when read aloud
   - Varies sentence structure naturally
   - Uses specific details over vague claims
   - Maintains appropriate tone for context
   - Uses simple constructions (is/are/has) where appropriate
5. **No fabrication.** Before finalizing, ask: does the rewrite state any fact, name, number, date, or citation
   that isn't in the source? A fabrication is a defect even when it sounds more human than the vague original.
   When the source gives no basis for a specific, say what isn't known or cut the sentence — don't invent it.
6. Present the humanized version

## Output Format

Provide:
1. The rewritten text
2. A brief summary of changes made (optional, if helpful)

---

## Deterministic Verification (recommended for substantial texts)

The prose patterns above rely on you not forgetting to look. For longer texts, back that up with the deterministic
scripts in `scripts/`, which **guarantee** no anchored pattern (an em dash, "landscape", "boils down to", a curly
quote) is silently missed. The machine layer lives in `${JSTACK_PLUGIN_ROOT}/skills/humanize/references/en-taxonomy.md` (rules `EN-1`..`EN-57`). For an
LLM-free check, a writing brief or a project check, read `prose-lint.md` in the same directory.

1. Save the input to `_workspace/{run_id}/01_input.txt`.
2. **Prescan** — deterministically list every anchored candidate:
   ```
   node ${JSTACK_PLUGIN_ROOT}/skills/humanize/scripts/prescan.js \
     --input _workspace/{run_id}/01_input.txt \
     --taxonomy ${JSTACK_PLUGIN_ROOT}/skills/humanize/references/en-taxonomy.md \
     --out _workspace/{run_id}/02_candidates.json
   ```
   (prescan runs `lint_taxonomy.js` first; it aborts if the taxonomy is malformed.)
3. **Adjudicate** — as you rewrite, account for **every** candidate in `02_candidates.json`: either you changed it
   (record it in `findings[]` with the same `candidate_id`) or you deliberately kept it (record it in `kept[]` with
   a short `evidence` token, e.g. a literal physical use). Echo `meta.taxonomy_hash` from the candidates file. Write
   `_workspace/{run_id}/02_detection.json`. Schema: see the contract in `${JSTACK_PLUGIN_ROOT}/skills/humanize/references/en-taxonomy.md`.
4. **Reconcile** — enforce the guarantee:
   ```
   node ${JSTACK_PLUGIN_ROOT}/skills/humanize/scripts/reconcile.js \
     --candidates _workspace/{run_id}/02_candidates.json \
     --detection _workspace/{run_id}/02_detection.json \
     --taxonomy ${JSTACK_PLUGIN_ROOT}/skills/humanize/references/en-taxonomy.md \
     --input _workspace/{run_id}/01_input.txt
   ```
   Exit code != 0 means an anchored candidate went unaccounted (or a hash/evidence violation). Revisit those spans
   and rerun. This is what turns "I think I caught them all" into "the tool proved I did."

Self-test the machine layer any time with `node ${JSTACK_PLUGIN_ROOT}/skills/humanize/tests/run_tests.js` (normal + failure-path gates).

**Before (AI-sounding):**
> Great question! Here is an essay on this topic. I hope this helps!
>
> AI-assisted coding serves as an enduring testament to the transformative potential of large language models, marking a pivotal moment in the evolution of software development. In today's rapidly evolving technological landscape, these groundbreaking tools—nestled at the intersection of research and practice—are reshaping how engineers ideate, iterate, and deliver, underscoring their vital role in modern workflows.
>
> At its core, the value proposition is clear: streamlining processes, enhancing collaboration, and fostering alignment. It's not just about autocomplete; it's about unlocking creativity at scale, ensuring that organizations can remain agile while delivering seamless, intuitive, and powerful experiences to users. The tool serves as a catalyst. The assistant functions as a partner. The system stands as a foundation for innovation.
>
> Industry observers have noted that adoption has accelerated from hobbyist experiments to enterprise-wide rollouts, from solo developers to cross-functional teams. The technology has been featured in The New York Times, Wired, and The Verge. Additionally, the ability to generate documentation, tests, and refactors showcases how AI can contribute to better outcomes, highlighting the intricate interplay between automation and human judgment.
>
> - 💡 **Speed:** Code generation is significantly faster, reducing friction and empowering developers.
> - 🚀 **Quality:** Output quality has been enhanced through improved training, contributing to higher standards.
> - ✅ **Adoption:** Usage continues to grow, reflecting broader industry trends.
>
> While specific details are limited based on available information, it could potentially be argued that these tools might have some positive effect. Despite challenges typical of emerging technologies—including hallucinations, bias, and accountability—the ecosystem continues to thrive. In order to fully realize this potential, teams must align with best practices.
>
> In conclusion, the future looks bright. Exciting times lie ahead as we continue this journey toward excellence. Let me know if you’d like me to expand on any section!

**After (Humanized):**
> AI coding assistants speed up some tasks. In a 2024 study by Google, developers using Codex completed simple functions 55% faster than a control group, but showed no improvement on debugging or architectural decisions.
>
> The tools are good at boilerplate: config files, test scaffolding, repetitive refactors. They are bad at knowing when they are wrong. I have mass-accepted suggestions that compiled, passed lint, and still did the wrong thing because I stopped paying attention.
>
> Mira, an engineer at a fintech startup I interviewed, said she uses Copilot "like autocomplete for boring code" but reviews every line before committing. Jake, a senior dev at a larger company, disabled it after it kept suggesting patterns from a deprecated internal library.
>
> The productivity claims are hard to verify. GitHub says Copilot users "accept 30% of suggestions," but acceptance is not correctness, and correctness is not value. The 2024 Uplevel study found no statistically significant difference in pull-request throughput between teams with and without AI assistants.
>
> None of this means the tools are useless. It means they are tools. They do not replace judgment, and they do not eliminate the need for tests. If you do not have tests, you cannot tell whether the suggestion is right.

**Changes made:**
- Removed chatbot artifacts ("Great question!", "I hope this helps!", "Let me know if...")
- Removed significance inflation ("testament", "pivotal moment", "evolving landscape", "vital role")
- Removed promotional language ("groundbreaking", "nestled", "seamless, intuitive, and powerful")
- Removed vague attributions ("Industry observers") and replaced with specific sources (Google study, named engineers, Uplevel study)
- Removed superficial -ing phrases ("underscoring", "highlighting", "reflecting", "contributing to")
- Removed negative parallelism ("It's not just X; it's Y")
- Removed rule-of-three patterns and synonym cycling ("catalyst/partner/foundation")
- Removed false ranges ("from X to Y, from A to B")
- Removed em dashes, emojis, boldface headers, and curly quotes
- Removed copula avoidance ("serves as", "functions as", "stands as") in favor of "is"/"are"
- Removed formulaic challenges section ("Despite challenges... continues to thrive")
- Removed knowledge-cutoff hedging ("While specific details are limited...")
- Removed excessive hedging ("could potentially be argued that... might have some")
- Removed filler phrases ("In order to", "At its core")
- Removed generic positive conclusion ("the future looks bright", "exciting times lie ahead")
- Replaced media name-dropping with specific claims from specific sources
- Used simple sentence structures and concrete examples

---

## Reference

This skill is based on [Wikipedia:Signs of AI writing](https://en.wikipedia.org/wiki/Wikipedia:Signs_of_AI_writing), maintained by WikiProject AI Cleanup. The patterns documented there come from observations of thousands of instances of AI-generated text on Wikipedia.

Key insight from Wikipedia: "LLMs use statistical algorithms to guess what should come next. The result tends toward the most statistically likely result that applies to the widest variety of cases."
