# How we design websites: skills, tools and checks

This is the method behind our new demo websites. You can use it by hand, or give it to Claude: there is a prompt to copy at the end.

## In short

1. Study the visitor and 5 of the best websites before drawing anything.
2. Give each site one idea and one big moment. Keep the rest calm.
3. Design the phone and the computer with the same care.
4. Look at real screenshots, list the faults, and refine at least once.

## The order of work

| Step | What you do | You have |
|---|---|---|
| 1. Visitor | Who comes, what worries them, what makes them ring | the questions the page must answer |
| 2. Words | Real names, prices, steps and hours first. No filler text | finished text for every page |
| 3. Research | Study 5 or more top sites. For each: what it does well, what we take, what we leave | 5 to 7 design decisions, each with its source |
| 4. Ideas | Write 3 really different ideas for the first screen, score them, pick one | one line that describes the site |
| 5. System | Fix colours, text sizes, spacing, corners and icons before any code | a small style sheet |
| 6. Preview | Make a working HTML page with real words and real photos | something people can click |
| 7. Check | Take screenshots on computer and phone, and list every fault | a fault list, most important first |
| 8. Refine | Fix the list, then look again | the version you show |

## The skills

| Skill | The main point |
|---|---|
| **Research** | Take the idea, never the look, words or pictures of another site |
| **Pro level** | It should feel as if an expensive studio made it, and be clear within 5 seconds |
| **Page story** | Finish this sentence: "It's the site where ..." If you can't, the idea is too weak |
| **Phones and enquiries** | The page must bring calls and bookings, not only look good |
| **Visitors and trust** | Prices, real people, honest reviews and a clear next step |
| **Motion and 3D** | One big moment for each page, light enough for an ordinary PC and phone |
| **True to life** | A machine, a building or a body looks as it does in reality |
| **Fast pages** | Words first, then the first picture, then everything else |
| **Found on Google** | All words are in the HTML, and each page answers one need |
| **Final check** | Go through the checklist below before anyone sees it |

## The tools

| Tool | We use it for | Good to know |
|---|---|---|
| **Claude Code** (Opus) | research, words, design and code | "Max effort" gives the boldest designs but uses far more tokens. Keep it for first screens and 3D |
| **Mobbin** | real screenshots of top websites and apps | search for one part at a time, such as "pricing section" |
| **Three.js** | live 3D in the browser | free (MIT licence) |
| **GSAP** | scroll and animation | free for normal client websites |
| **React and Vite** | building the demo sites | our client sites stay on WordPress and Kadence |
| **Pexels** | free photos | write down the maker and link of each photo. Check for faces, logos and signs |
| **Fontsource** | free fonts stored on our own site | choose the OFL licence |

## Rules that make the biggest difference

**First screen**
- Headline, text and button stand together in one block: on the left on a computer, with the picture on the right.
- Never split a headline around a picture.
- Say what it is and where, and show the main button and the phone number without scrolling.

**Words**
- They must be easy to read over any picture. Check the brightest and the darkest spot behind them.
- Be exact and plain: "First visit £98, 50 minutes" beats "affordable, world-class care".

**Look**
- One colour means "press here" and nothing else.
- Use 5 or 6 text sizes with clear jumps. Body text is 17 or 18 px.
- Avoid the template look: rows of equal grey boxes, everything centred, the same shadow on everything.

**Movement**
- Every movement has a reason. Words and prices never wait for an animation.
- If an animation holds the screen, add a button to skip it.
- Prices, forms and contact details stay calm.

**Trust and enquiries**
- Use one main button text everywhere, such as "Book a first visit", and say what happens next.
- Show real prices, or a "from" price and what it depends on.
- Never use invented reviews, false countdowns or "only 2 left" on a client's site.
- Ask for little in a form: a name and one way to reach them.

**Speed**
- Aim for no more than 1 MB on a phone and 2 MB on a computer before the first scroll.
- Load 3D, video and animation after the words can be read.

## Checklist before you show a design

- [ ] A stranger knows within 5 seconds what it is, where it is and what to press
- [ ] Checked at 360, 390, 768, 1440 and 1920 px: no sideways scroll, no cut or covered words
- [ ] Phone numbers stay on one line
- [ ] Buttons are at least 44 px high on a phone
- [ ] Words over pictures can be read at every point of the scroll
- [ ] Every animation can be skipped
- [ ] Tried on an ordinary office PC, not only a fast one
- [ ] It still convinces when you cover the big effect with your hand
- [ ] Prices, hours and phone number are the same on every page
- [ ] It would look wrong with another company's name on it
- [ ] The preview is one HTML file that opens with a double click

**A quick test with people:** show the first screen to five colleagues for 5 seconds. Ask what the business does, what they remember and what they could do there. If fewer than four know what the business does, the first screen isn't clear enough.

## Prompt to copy into Claude

Attach this file and fill in the brackets.

```text
Design a website for [type of business] in [town]. Follow the attached design guide.

Pages: [home, about, services, contact]
Main action: [book a visit / get a quote / ring us]
Visitors worry about: [price, trust, time ...]
Real facts to use: [prices, hours, team, area]
Brand colours, logo and fonts: [attach them, or "choose for me"]

Work in this order and stop after step 2 for my yes:
1. Study at least 5 top websites, from this trade and from other fields. Give me the
   links, what each does well and what we take from it.
2. Give me 3 really different ideas for the first screen. Score them strictly and
   recommend one.
3. Make a working preview as ONE standalone HTML file, for phone and computer, with
   real words and no filler text.
4. Judge it like a strict design director: name the 3 weakest points and fix them.
5. Tell me honestly what you could not check.
```

## What we learned on the first demo site

- **Real screenshots matter most.** The code looked right, but only screenshots showed the glass that looked like plastic and the text that covered other text.
- **Test on a normal office PC.** Our first 3D scene dropped to a plain version on one, so people saw the weak design.
- **The boldest layout is not always the clearest.** We put a headline on both sides of a 3D object. It impressed people, but the text looked broken.
- **Accuracy comes before beauty.** If you show how something real looks, check it against a trusted source first.
