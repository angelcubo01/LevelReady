import { PAPERS, type Option, type Paper, type Question, type Unit } from '../exam'

export function options(items: string[]): Option[] {
  return items.map((text, index) => ({ id: String.fromCharCode(65 + index), text }))
}

export function unit(paper: Paper, part: number, instructions: string, rest: Partial<Unit>): Unit {
  return { paper, part, title: PAPERS[paper].parts[part - 1], instructions, passages: [], questions: [], clips: [], writing: [], ...rest }
}

export function question(
  number: number, prompt: string, choices: string[], answers: string[], evidence: string,
  explanation: string, skill: string, drill: string, extra: Partial<Question> = {}, distractors = '',
): Question {
  return { id: 'q' + number, number, prompt, options: options(choices),
    key: { answers, partial: [], evidence, explanation, distractors, skill, drill: drill || 'Explain which clue supports your answer in one sentence, then find another similar clue.', cue: evidence }, ...extra }
}

const p1Rows: [string[], string, string, string, string][] = [
  [['idea', 'sense', 'effect', 'notice'], 'B', 'a real sense of what', '“A sense of” means an impression or understanding of something.', 'A and C are close in meaning but do not fit “a real … of” here.'],
  [['keep', 'go', 'get', 'put'], 'A', 'keep track of', '“Keep track of” means to monitor something.', 'Neither “get” nor “put” works with “track of” here.'],
  [['provided', 'involved', 'concerned', 'included'], 'B', 'involved in drawing', '“Be involved in” plus a gerund describes participation.', '“Concerned” would usually take “with” or “about” in this context.'],
  [['well', 'much', 'far', 'long'], 'C', 'go so far as to', '“Go so far as to” introduces an action beyond what is expected.', 'The following “as” completes the phrase “so far as to”.'],
  [['heavy', 'strong', 'deep', 'full'], 'B', 'a strong impression', '“Strong” naturally describes the impression an experience makes.', '“Deep” often goes with nouns such as “interest”.'],
  [['turned', 'picked', 'brought', 'set'], 'A', 'turned out to be', '“Turn out to be” signals a result discovered later.', '“Set out to” describes an initial aim.'],
  [['appointment', 'decision', 'conclusion', 'arrangement'], 'C', 'reach a firm conclusion', '“Reach a conclusion” means deciding after considering the evidence.', '“Decision” usually goes with “make”.'],
  [['sight', 'face', 'touch', 'point'], 'A', 'lose sight of', '“Lose sight of” means to stop paying attention to something.', '“Point” can mean an argument but does not fit this phrase.'],
]

const p2Rows: [string, string, string][] = [
  ['than', 'rather than buying one', '“Rather than” introduces the rejected alternative.'],
  ['for', 'account for the damage', '“Account for” means explain or justify.'],
  ['so', 'so little light that', '“So little” followed by a noun and “that” introduces a consequence.'],
  ['who', 'the volunteer who had opened', '“Who” refers to the person performing the action. “That” also works.'],
  ['been', 'had been left untouched', 'The past perfect passive uses “had been” and a past participle.'],
  ['what', 'explain what had happened', '“What” introduces an indirect question and is the subject of “had happened”.'],
  ['on', 'on her own', '“On one’s own” means alone or without help.'],
  ['up', 'ended up leaving', '“End up” plus a gerund describes a final outcome.'],
]
const p3Rows: [string, string, string, string][] = [
  ['ARRANGE', 'arrangement', 'the original arrangement of the stalls', 'The article and the adjective “original” require a noun.'],
  ['ACCESS', 'accessible', 'remained accessible to deliveries', 'The adjective “accessible” follows the linking verb “remained”.'],
  ['NOTICE', 'unnoticed', 'would otherwise go unnoticed', 'The context requires a negative meaning. Something goes unnoticed.'],
  ['RELY', 'reliable', 'a more reliable record', '“Record” needs an adjective. Change the y in “rely” to i to form “reliable”.'],
  ['OCCASION', 'occasionally', 'notes occasionally disagree', '“Occasionally” is an adverb modifying “disagree”.'],
  ['APPROVE', 'disapproval', 'expressed strong disapproval', 'The opposition that follows calls for the negative noun “disapproval”.'],
  ['EXPLAIN', 'explanations', 'several different explanations', '“Several” takes a plural countable noun.'],
  ['LONG', 'length', 'its full length', '“Long” changes its root to form the noun “length”.'],
]
const p4Rows: [string, string, string, string[], string[], string][] = [
  ['I last saw Sam in March.', 'SINCE', 'I {{25}} March.', ['have not seen sam since', 'haven’t seen sam since'], ['have not seen', 'haven’t seen', 'sam since'], '“Since” marks a starting point. “Have not seen” links it to the present.'],
  ['“Have you checked the lock?” Leo asked me.', 'WHETHER', 'Leo asked me {{26}} the lock.', ['whether i had checked', 'whether i’d checked'], ['whether i', 'had checked', 'i’d checked'], '“Whether” introduces the indirect question. “Had checked” preserves the time sequence.'],
  ['You do not need to book a place in advance.', 'HAVE', 'You {{27}} a place in advance.', ['do not have to book', 'don’t have to book'], ['do not have', 'don’t have', 'to book'], '“Do not have to” means there is no obligation.'],
  ['The storm prevented us from finishing the work.', 'ABLE', 'We {{28}} the work because of the storm.', ['were not able to finish', 'weren’t able to finish'], ['were not able', 'weren’t able', 'to finish'], '“Were not able to finish” keeps the past meaning of inability.'],
  ['I regret telling Sam about the plan.', 'WISH', 'I {{29}} Sam about the plan.', ['wish i had not told', 'wish i hadn’t told'], ['wish i', 'had not told', 'hadn’t told'], '“Wish” plus the past perfect expresses regret about a past action.'],
  ['The room was too cold for anyone to work in.', 'ENOUGH', 'The room {{30}} for anyone to work in.', ['was not warm enough', 'wasn’t warm enough'], ['was not', 'wasn’t', 'warm enough'], 'In “warm enough”, the adverb follows the adjective.'],
]

const p5Passage = [
  'On the first Saturday in October, I unlocked the old signal box with an enormous key and tried to remember why I had volunteered to give the first guided tour. From the platform, the building had always looked quite grand. Inside, it smelled faintly of damp wood and there was just enough space for two people to pass on the stairs, provided neither of them was carrying a bag. I had prepared for questions about the history of the railway. I had not prepared for the prospect of leading twelve strangers up those stairs.',
  'I had joined the small group looking after the signal box, mainly because I worked nearby and could let a builder in at short notice. For months, I thought of myself as the person who dealt with keys and phone calls. Then a former signal operator called Ruth turned up with a folder of photographs. She told me the names of colleagues who appeared at the edges of the pictures and described the vegetable patch they had kept beside the tracks. None of that was in the official records. I began to understand how much would be missing from the tour if I relied on dates and equipment alone.',
  'Ruth agreed to listen to my rehearsal. I expected her to object when I accidentally gave the wrong year for a painting. Instead, she interrupted five minutes later, during my description of the large red levers. I was listing what each one controlled. She suggested that I ask my visitors to work out why one of them was shorter than the others. I wasn’t convinced. The answer seemed obvious once you knew it, and I worried that guessing would make people feel put on the spot. Ruth told me to give them time to look around before asking.',
  'My first group included two brothers who had scarcely spoken since arriving. When I finally asked Ruth’s question, the younger one looked underneath the frame and noticed a link that I had never pointed out. His brother had a different theory and soon they were consulting someone else in the group. In the end they were both partly right. It was the only moment when I forgot to check my notes. There was a pleasure in standing back and listening, which had never been part of my idea of giving a tour.',
  'We have had to make changes since that autumn. We now take smaller groups and display copies of the photographs downstairs for those who choose to stay there. Some visitors have brought material of their own, including a postcard that helped us date a change to the roof. I still like a tour to have a clear route and an end time. What I have given up is the idea that I should decide in advance what everyone finds most interesting. It turns out that the least predictable part of the visit is often the part I remember.',
].join('\n\n')
const p5Rows: [string, string[], string, string, string, string][] = [
  ['What is the writer mainly concerned about in the first paragraph?', ['Remembering the railway facts', 'Managing visitors in a confined space', 'Finding enough people for the tour', 'Disappointing the organisers'], 'B', 'I had not prepared for the prospect of leading twelve strangers up those stairs.', 'The unexpected worry was guiding a group through a narrow space.', 'A mentions history, but the writer had prepared for those questions.'],
  ['What did Ruth’s photographs make the writer realise?', ['The records had been damaged.', 'The equipment was less unusual than expected.', 'The tour needed to include everyday experiences.', 'Visitors would be especially interested in gardening.'], 'C', 'how much would be missing from the tour if I relied on dates and equipment alone', 'Everyday stories complete the official history.', 'D assumes the visitors shared a particular interest without evidence.'],
  ['Why was the writer doubtful about Ruth’s suggestion?', ['The visitors might feel uncomfortable.', 'There were several equally correct answers.', 'The lever was hard for visitors to see.', 'Ruth was likely to give away the answer.'], 'A', 'I worried that guessing would make people feel put on the spot.', '“Put on the spot” means feeling pressure to answer.', 'B refers to what happened later, after the initial doubt.'],
  ['What surprised the writer about the brothers?', ['They already knew how the levers worked.', 'They preferred looking at the photographs.', 'They noticed a mistake in the dates.', 'They began to explore the question with other people.'], 'D', 'soon they were consulting someone else in the group', 'The writer is surprised that the question brings other visitors into the discussion.', 'A goes too far. Each brother had only a partly correct theory.'],
  ['What does the writer mean by “standing back” in the fourth paragraph?', ['Moving to a safer place', 'Letting the visitors lead the discussion', 'Checking a detail away from the group', 'Waiting for Ruth to intervene'], 'B', 'a pleasure in standing back and listening', '“Standing back” means letting others speak and listening to them.', 'A takes the phrase literally in a conversational context.'],
  ['What view does the writer express in the final paragraph?', ['A good tour should follow the same script.', 'Unexpected contributions can make a visit better.', 'Visitor groups should be allowed to set the end time.', 'Displaying photographs is more important than a tour.'], 'B', 'the least predictable part of the visit is often the part I remember', 'The writer values unexpected contributions while keeping the tour structured.', 'C conflicts with the preference for a fixed schedule.'],
]
const p6Options = [
  'It soon became clear, however, that neither road was quite as quiet as it appeared on paper.',
  'Some people still choose it, and for good reason.',
  'In the end, we settled on a much less dramatic way of using the information.',
  'For that comparison to mean anything, we had to visit at the same time of day.',
  'This was the first obstacle we had encountered since setting out.',
  'Their reactions suggested that the map would need more than two categories.',
  'Once we had done this, a different pattern began to emerge.',
]
const p6Rows: [string, string, string, string][] = [
  ['A', 'The council had already identified two roads / On the first', '“Neither road” refers back to both roads. The next lines explain the problem with each.', 'E assumes a particular obstacle has already been described.'],
  ['D', 'compare these places properly / At first we could only manage mornings', '“That comparison” connects to the previous sentence. The next sentence explains the timing.', 'G assumes an action has already been completed. The team is still planning.'],
  ['G', 'we asked volunteers to take turns / Afternoon traffic', '“Once we had done this” refers to the change in data collection. The new pattern follows.', 'D suggests a time control that the shifts already address.'],
  ['F', 'a group of volunteers to try both walks / The benches', '“Their reactions” refers to the volunteers and introduces factors beyond noise.', 'A needs two roads that looked quiet on a map.'],
  ['B', 'The shortest route kept its original name / If you only have', '“It” refers to the short route. The next sentence explains why someone might favour it.', 'F needs a group whose reactions have just been described.'],
  ['C', 'we talked briefly about drawing up a league table / the map we eventually published', '“A much less dramatic way” contrasts with ranking streets and introduces the descriptive map.', 'B requires a specific alternative that people can choose.'],
]
const p7Passages = [
  'I started repairing bags in the back room of a small bookshop. A colleague said she would teach me to replace a zip if I helped her sort some boxes after closing time. I expected to save money, yet I ended up working on items I could have replaced without much expense. The part I liked was noticing the ways people had adapted their belongings over time. One owner had added loops inside a case to hold pencils. I thought it was an unusually clever solution. Later, I began setting aside evenings with no customers at all, so I could practise a new technique without feeling watched.',
  'The first thing I repaired was a net for my cousin’s garden. It tore again the next morning, which was embarrassing, but seeing where the knots had slipped taught me more than the careful demonstration I had followed. These days I travel between several villages, carrying a small kit, and I only accept work that fits the tools I have on me. One benefit of moving around is that different people ask for different things. I occasionally show them how to finish the job, but charging for a lesson never interested me. My favourite visits are the ones where I have to make sense of an object I have never seen before.',
  'When our rowing club borrowed a shed from a neighbour, we found it full of broken stools. Making them sturdy again was useful, but it changed something else too. Members who generally arrived at different times began arranging to be there together. That habit lasted after we had finished the stools. Now I choose weekend jobs partly for that reason. Each collection of work has a limit, though. It is the only way I can reserve time for my own training. I am gradually building a shelf of spare parts, because waiting for a particular screw or bracket tends to hold up even the smallest repair.',
  'I used to take my boots to a woman who worked behind a supermarket. Her business closed when the owner sold the site, and that was one reason I decided to learn about leather myself. My brother offered to sell the first pair I repaired at his stall. He meant well, but I kept them to remind myself how long the job had taken. Later I put a short guide online because nobody nearby taught the basics. I get a surprising number of messages from readers who have spotted ways to improve a step. Some of those changes are now part of my routine.',
]
const p7Rows: [string, string, string][] = [
  ['learned something valuable by examining an unsuccessful repair', 'B', 'seeing where the knots had slipped taught me more'],
  ['began learning because a useful local service disappeared', 'D', 'Her business closed ... one reason I decided to learn'],
  ['noticed a project created lasting changes in how a group socialised', 'C', 'That habit lasted after we had finished the stools.'],
  ['sometimes chooses time alone specifically to learn', 'A', 'evenings with no customers at all, so I could practise a new technique'],
  ['benefits from feedback on instructions they shared publicly', 'D', 'readers who have spotted ways to improve a step'],
  ['limits the work they accept because of what they can carry', 'B', 'only accept work that fits the tools I have on me'],
  ['found the task satisfying for reasons different from the one originally expected', 'A', 'I expected to save money ... The part I liked was noticing'],
  ['makes sure a separate activity is protected when arranging work', 'C', 'reserve time for my own training'],
  ['refused an opportunity to give up the first item they fixed', 'D', 'He meant well, but I kept them'],
  ['enjoys having to identify the purpose of something unfamiliar', 'B', 'make sense of an object I have never seen before'],
]

export const readingDemo: Unit[] = [
  unit('reading', 1, 'Choose the answer (A, B, C or D) which best fits each gap.', {
    passages: [{ label: 'Mapping a neighbourhood', text: 'Before we started making a community map, nobody had a real {{1}} of what it would involve. The original task was to {{2}} track of changes to garden walls, but a group of local teenagers soon became {{3}} in drawing the paths between them. One volunteer would even go so {{4}} as to knock on people’s doors to ask where the old entrances had been.\n\nWhat made a {{5}} impression on me was the amount of knowledge that nobody had written down. A narrow lane that looked unimportant to us {{6}} out to be the original approach to a small pottery. We could not reach a firm {{7}} about the exact location of the kiln, but it was still worth marking the site. Without the map, the next generation might easily lose {{8}} of the role the pottery once played.' }],
    questions: p1Rows.map(([choices, answer, evidence, explanation, distractor], i) => question(i + 1, 'Gap ' + (i + 1), choices, [answer], evidence, explanation, 'Collocations and expressions', 'Write a sentence of your own using “' + evidence + '”.', {}, distractor)),
  }),
  unit('reading', 2, 'Write one word in each gap.', {
    passages: [{ label: 'A second chance', text: 'Mara suggested fixing the lamp rather {{9}} buying one. She could account {{10}} the damage to the shade, since it had fallen off her desk, but it was hard to see why it gave out {{11}} little light that she could no longer read by it. She asked the volunteer {{12}} had opened the local repair café, who agreed to take a look.\n\nInside, the cable had {{13}} left untouched by the fall. The volunteer tried to explain {{14}} had happened, then handed Mara a different bulb to test. She wanted to fix the shade {{15}} her own, so she asked to borrow a pair of pliers. In the end she ended {{16}} leaving not only with her lamp, but with a set of instructions she could use for a similar repair.' }],
    questions: p2Rows.map(([answer, evidence, explanation], i) => question(i + 9, 'Gap ' + (i + 9), [], i === 3 ? [answer, 'that'] : [answer], evidence, explanation, 'Grammar in context', 'Change the subject or tense in “' + evidence + '” while keeping the structure.')),
  }),
  unit('reading', 3, 'Use the word given in capitals to form a word that fits each gap.', {
    passages: [{ label: 'Taking notes at the market', text: 'In a small port town, volunteers began recording the original {{17}} of the stalls at the Saturday market. They wanted to know which parts remained {{18}} to deliveries and which details would otherwise go {{19}}. Rather than relying on memory, they took photographs to build a more {{20}} record.\n\nThe volunteers’ notes {{21}} disagree, especially about why one passage was closed. A few traders expressed strong {{22}} of the closure while others felt it had protected pedestrians. There are several different {{23}} in the archive. The team eventually recorded the passage over its full {{24}} and added the dates on which temporary gates had been installed.' }],
    questions: p3Rows.map(([stem, answer, evidence, explanation], i) => question(i + 17, 'Gap ' + (i + 17), [], [answer], evidence, explanation, 'Word formation', 'Write another form of ' + stem + ' and write a sentence showing which part of speech you need.', { stem })),
  }),
  unit('reading', 4, 'Complete the second sentence using two to five words, including the key word. Do not change the key word.', {
    questions: p4Rows.map(([first, stem, second, answers, partial, explanation], i) => {
      const item = question(i + 25, first + '\n' + second, [], answers, first, explanation, 'Sentence transformation', 'Repeat the transformation with a different subject and the same key word.', { stem })
      item.key.partial = partial
      return item
    }),
  }),
  unit('reading', 5, 'Read the text and choose the best answer (A, B, C or D) for each question.', {
    passages: [{ label: 'The signal box', text: p5Passage }],
    questions: p5Rows.map(([prompt, choices, answer, evidence, explanation, distractor], i) => question(i + 31, prompt, choices, [answer], evidence, explanation, 'Inference and comprehension', 'Paraphrase the extract and check which option keeps its meaning.', {}, distractor)),
  }),
  unit('reading', 6, 'Choose the sentence (A–G) that fits each gap. Use each sentence only once. There is one extra sentence.', {
    passages: [{ label: 'Finding a quieter way across town', text: 'When our residents’ group asked whether people would walk more if there were quieter routes, the answer was usually yes. The difficulty was agreeing what quiet meant. The council had already identified two roads that carried little traffic. {{37}} On the first, the school gates opened directly onto the pavement. On the second, deliveries to the shops started before seven.\n\nWe marked six points where walkers noticed a sudden change in noise. There was little point in testing one street on Sunday evening and another at eight on Monday morning. We needed a way to compare these places properly. {{38}} At first we could only manage mornings, because some of us had work in the afternoon. Later, we asked volunteers to take turns so that we could check the same places at different set times. {{39}} Afternoon traffic was not consistently heavier. It often moved away from the main road, though, which made a side street unexpectedly busy.\n\nWe took the two most promising routes and asked a group of volunteers to try both walks. They were told to make a brief note when something affected how comfortable they felt. {{40}} The benches beside the busy road, for example, allowed one walker to make the journey without stopping at a café, while a dog in a garden put another off a stretch we had labelled peaceful. These things did not show up in the traffic counts.\n\nWe also discovered that someone in a hurry did not necessarily prefer a quiet detour. The shortest route kept its original name because it had a purpose of its own. {{41}} If you only have ten minutes before the train, several extra crossings may matter more to you than a few vans.\n\nAt one meeting, we talked briefly about drawing up a league table, with a precise score for every street. {{42}} The map we eventually published simply indicates places with benches, less traffic or good lighting. It lets people decide what matters today, which may be different from what mattered on their previous trip.' }],
    questions: p6Rows.map(([answer, evidence, explanation, distractor], i) => question(i + 37, 'Gap ' + (i + 37), p6Options, [answer], evidence, explanation, 'Cohesion and reference', 'Find a clue on each side of the gap. Explain how each one connects to the missing sentence.', {}, distractor)),
  }),
  unit('reading', 7, 'For each question, choose the correct section (A–D). Sections may be chosen more than once.', {
    passages: p7Passages.map((text, i) => ({ label: String.fromCharCode(65 + i), text })),
    questions: p7Rows.map(([prompt, answer, evidence], i) => question(i + 43, 'Which person ' + prompt + '?', ['Section A', 'Section B', 'Section C', 'Section D'], [answer], evidence, 'Section ' + answer + ' expresses the same idea in different words. Find the detail linking the quotation to the statement.', 'Finding details and paraphrases', 'Underline two phrases with the same meaning and write a third paraphrase.')),
  }),
]
