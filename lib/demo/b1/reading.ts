import type { Unit } from '../../exam'
import { levelUnit, rows } from '../build'

const DRILL_GIST = 'Say in your own words what the message is for, then underline the words that prove it.'
const DRILL_MATCH = 'Underline every requirement in the description, then tick them off one by one in the text you chose.'
const DRILL_DETAIL = 'Find the sentence that supports your answer and rewrite it using different words.'
const DRILL_GAP = 'Read the sentence before and after the gap, then say why the other sentences do not fit.'

const shortTexts: Unit = levelUnit('b1', 'reading', 1, 'Read each message and choose the correct answer (A, B or C).', {
  questions: rows('b1', 'reading', 1, [
    {
      prompt: 'Note on the kitchen table:\n“Dan, I’ve gone to the supermarket. There’s some soup in the fridge for your lunch. Please don’t wait for me – I’ll be back at about two o’clock. Mum”\nWhy has Mum written this note?',
      choices: ['to ask Dan to buy some food', 'to tell Dan where his lunch is', 'to say that she will cook lunch at two o’clock'], answers: ['B'],
      evidence: 'There’s some soup in the fridge for your lunch', explanation: 'Mum says the soup is in the fridge for Dan’s lunch, so the note tells him where to find it.',
      distractors: 'A is wrong because Mum is the one shopping. C is wrong because two o’clock is when she returns, not when she cooks.', skill: 'Reading for gist', drill: DRILL_GIST,
    },
    {
      prompt: 'Email from Parkside Gym:\n“From next Monday, the swimming pool will close at 8 p.m. instead of 9 p.m. because of repair work. The gym and the café will stay open until 10 p.m. as usual.”\nWhat is changing next Monday?',
      choices: ['The pool will close earlier.', 'The café will open later.', 'The gym will close for repairs.'], answers: ['A'],
      evidence: 'the swimming pool will close at 8 p.m. instead of 9 p.m.', explanation: 'The pool will shut at 8 p.m. instead of 9 p.m., which is earlier than before.',
      distractors: 'The café and the gym keep their usual hours, so B and C are wrong.', skill: 'Reading for detail', drill: DRILL_DETAIL,
    },
    {
      prompt: 'Text message from Lucy to Sara:\n“I’m stuck on a late train and I’ll miss the start of the film. Can you pick up the tickets and keep me a seat? I’ll find you inside.”\nWhat does Lucy want Sara to do?',
      choices: ['wait for her outside the cinema', 'buy her a ticket for a different film', 'go in and save a place for her'], answers: ['C'],
      evidence: 'Can you pick up the tickets and keep me a seat?', explanation: '“Keep me a seat” means save a place for her, and Lucy says she will find Sara inside.',
      distractors: 'Lucy will meet Sara inside, so A is wrong. Nothing is said about a different film.', skill: 'Understanding a request', drill: DRILL_GIST,
    },
    {
      prompt: 'Notice at the bus station:\n“LOST: a black rucksack with a blue water bottle inside. It was left on the number 14 bus on Tuesday morning. If you find it, please take it to the Tourist Office in High Street.”\nWhat should somebody do if they find the rucksack?',
      choices: ['leave it at the bus station', 'take it to the Tourist Office', 'give it back to the bus driver'], answers: ['B'],
      evidence: 'please take it to the Tourist Office in High Street', explanation: 'The notice clearly asks finders to take the rucksack to the Tourist Office.',
      distractors: 'The bus station and the driver are not mentioned as places to return it.', skill: 'Reading for detail', drill: DRILL_DETAIL,
    },
    {
      prompt: 'Email from a bookshop:\n“Hello Kim, thank you for applying for the part-time job. We would like to meet you on Thursday. Please bring a list of your last jobs. Could you tell us if three o’clock suits you? Helen Park”\nWhat does Helen want Kim to do?',
      choices: ['send a list of her jobs by post', 'say whether the time is good for her', 'choose a different day for the meeting'], answers: ['B'],
      evidence: 'Could you tell us if three o’clock suits you?', explanation: 'Helen asks if three o’clock suits Kim, so Kim must say whether the time is good for her.',
      distractors: 'Kim has to bring the list to the meeting, not post it, and the day is already fixed.', skill: 'Understanding a request', drill: DRILL_GIST,
    },
  ]),
})

const courses = [
  ['A', 'Beginners’ Photography. Saturday mornings, 10 to 12, for six weeks. Learn how to take better pictures with your camera or your phone. You will practise in the town park, so bring warm clothes. Small groups of up to eight people. No experience is needed. The course costs £60.'],
  ['B', 'Cooking for One. Tuesday evenings, 7 to 9. Quick and cheap meals for people who live alone or have little time. You eat what you make, and the ingredients are included in the £45 fee. The course lasts four weeks, and you will take home a simple recipe book.'],
  ['C', 'Conversational Spanish. Thursdays, 6.30 to 8 p.m. This course is for people who are going to travel in Spain or Latin America. We do mostly speaking practice and very little grammar. The course book costs £12 extra. Ten weeks.'],
  ['D', 'Home Repairs for Beginners. Two Sunday afternoons in October. Learn how to paint a wall, mend a dripping tap and put up shelves. Tools are provided, but bring old clothes. The price for two sessions is £30, and students pay half price.'],
  ['E', 'Yoga at Lunchtime. Monday to Friday, 12.30 to 1.15, at the Arts Centre next to the main shopping street. These gentle classes are perfect for people who work in offices and want to relax. Pay £5 for each class, and there is no need to book. Mats are provided.'],
  ['F', 'Creative Writing Workshop. Wednesday evenings, starting at 7.30. Write short stories, share them with the group and get friendly advice from the writer Maria Lowe. Bring a notebook or a laptop. The workshop runs for twelve weeks and costs £80.'],
  ['G', 'Running for Beginners. Meet outside the sports centre every Saturday at 8 a.m. Our friendly group includes people of all ages, and we start by mixing walking and running. It is free for members of the centre and £2 for other people. Each session finishes with breakfast in the café.'],
  ['H', 'First Aid Day. One Saturday in March, from 9 to 5. You will get a certificate at the end, which many employers ask for. Learn what to do in an emergency at home or at work. Lunch is included in the price of £55.'],
] as const

const matching: Unit = levelUnit('b1', 'reading', 2, 'Read the descriptions of five people and the eight texts about courses. Decide which course (A–H) suits each person best.', {
  passages: courses.map(([label, text]) => ({ label, text })),
  questions: rows('b1', 'reading', 2, [
    {
      prompt: 'Ben works in an office in the town centre and sits at a desk for most of the day. He would like some gentle exercise during his lunch break, but he never knows in advance if he will be free, so he cannot book classes.',
      choices: courses.map(([label]) => 'Text ' + label), answers: ['E'],
      evidence: 'gentle classes are perfect for people who work in offices', explanation: 'Text E offers gentle lunchtime classes for office workers, and it says there is no need to book.',
      distractors: 'G is exercise too, but it is on Saturday morning, not at lunchtime.', skill: 'Matching needs to texts', drill: DRILL_MATCH,
    },
    {
      prompt: 'Priya is going to work in Madrid for three months next spring. She has never learned Spanish, and she would like to be able to talk to people there. She does not enjoy studying grammar.',
      choices: courses.map(([label]) => 'Text ' + label), answers: ['C'],
      evidence: 'mostly speaking practice and very little grammar', explanation: 'Text C is for travellers and has mostly speaking practice with very little grammar.',
      distractors: 'The other courses do not teach languages.', skill: 'Matching needs to texts', drill: DRILL_MATCH,
    },
    {
      prompt: 'Tom is a student and has just bought his first flat. The walls need painting and the bathroom tap is dripping. He wants to do the work himself, but he has very little money.',
      choices: courses.map(([label]) => 'Text ' + label), answers: ['D'],
      evidence: 'students pay half price', explanation: 'Text D teaches painting and mending a tap, and students pay half price.',
      distractors: 'H is useful at home but does not teach repairs and costs more.', skill: 'Matching needs to texts', drill: DRILL_MATCH,
    },
    {
      prompt: 'Lena has just moved into a small flat on her own. She cooks the same pasta every night and would like to learn some new recipes. She works late, so she can only go to a class in the evening.',
      choices: courses.map(([label]) => 'Text ' + label), answers: ['B'],
      evidence: 'Quick and cheap meals for people who live alone or have little time', explanation: 'Text B is an evening course about quick meals for people who live alone.',
      distractors: 'F and C are in the evening too, but they are about writing and Spanish.', skill: 'Matching needs to texts', drill: DRILL_MATCH,
    },
    {
      prompt: 'Marco likes taking photos on his phone when he is on holiday and would like to get better at it. He is only free at the weekend in the mornings, and he prefers small groups to big classes.',
      choices: courses.map(([label]) => 'Text ' + label), answers: ['A'],
      evidence: 'Small groups of up to eight people', explanation: 'Text A is held on Saturday mornings, it is for phone cameras and it has small groups.',
      distractors: 'G is also on Saturday morning, but it is about running.', skill: 'Matching needs to texts', drill: DRILL_MATCH,
    },
  ]),
})

const hutText = [
  'Last summer I got a job at a mountain hut in the Alps. I had never worked in a place like that before, and I didn’t really know what to expect. My cousin Elena had done the same job two years earlier, and she told me it was the best summer of her life. She also told me to bring warm socks, and she was right about that, because even in July the nights were freezing.',
  'The hut is only open for three months, and you can only reach it on foot. Every morning at six I helped the cook, Gerda, to make breakfast for about forty walkers. Then I cleaned the bedrooms, washed the floors and carried supplies up from the path, where a small cable car left them. At first my arms hurt so much that I could hardly lift a cup. After two weeks, though, I stopped noticing the weight.',
  'The worst thing was not the work but the weather. One afternoon in August a storm arrived so quickly that we had no time to bring in the tables from outside. Gerda just laughed and said we should wait for the rain to stop. Then we sat in the kitchen together, and she told me stories about the climbers who had stayed there over the years. I realised that I liked listening to people more than I liked being busy.',
  'Of course, there were difficult days. Some guests complained about the food, or about sleeping in a room with ten strangers, and I had to learn to stay calm and polite. A few of them were rude, but most of them were kind. One old man left me a postcard of the mountain with a note that said, “Thank you for the best soup of my holiday.” I still keep it on my desk at home.',
  'I’m back at university now, but I’m already planning to return next summer. People ask me why I want to do the same hard job again. The truth is that I don’t miss the early mornings or the heavy bags. I miss the feeling of being somewhere simple, where the most important question of the day is whether the weather will be good enough for the walkers.',
].join('\n\n')

const longText: Unit = levelUnit('b1', 'reading', 3, 'Read the article about working at a mountain hut. For each question, choose the correct answer (A, B, C or D).', {
  passages: [{ label: 'A summer in the mountains', text: hutText }],
  questions: rows('b1', 'reading', 3, [
    {
      prompt: 'What did Elena tell the writer about the job?',
      choices: ['It was very easy to do.', 'She had enjoyed it very much.', 'It needed special training.', 'The pay was better than expected.'], answers: ['B'],
      evidence: 'the best summer of her life', explanation: 'Elena called it “the best summer of her life”, so she had enjoyed it a lot.',
      distractors: 'Elena only mentions warm socks as advice. Nothing is said about training or pay.', skill: 'Reading for detail', drill: DRILL_DETAIL,
    },
    {
      prompt: 'What was the problem for the writer in the first two weeks?',
      choices: ['She felt homesick.', 'Her arms hurt because of the work.', 'She could not understand Gerda.', 'She was often late for breakfast.'], answers: ['B'],
      evidence: 'my arms hurt so much that I could hardly lift a cup', explanation: 'Carrying supplies made her arms hurt, but after two weeks she stopped noticing the weight.',
      distractors: 'None of the other problems are mentioned in the text.', skill: 'Reading for detail', drill: DRILL_DETAIL,
    },
    {
      prompt: 'What did the writer learn about herself during the storm?',
      choices: ['She enjoys listening to people.', 'She is afraid of bad weather.', 'She prefers working outside.', 'She does not like cooking.'], answers: ['A'],
      evidence: 'I liked listening to people more than I liked being busy', explanation: 'While they waited in the kitchen, Gerda told stories and the writer realised she enjoys listening.',
      distractors: 'The weather was the worst thing, but she does not say she was afraid.', skill: 'Understanding opinion', drill: DRILL_DETAIL,
    },
    {
      prompt: 'What does the writer say about the guests at the hut?',
      choices: ['Most of them were unfriendly.', 'They wanted different food.', 'Most were kind, although some were difficult.', 'They stayed for too long.'], answers: ['C'],
      evidence: 'A few of them were rude, but most of them were kind', explanation: 'A few guests were rude, but most were kind.',
      distractors: 'Some guests complained about the food, but the text does not say that they all wanted something different.', skill: 'Understanding attitude', drill: DRILL_DETAIL,
    },
    {
      prompt: 'Why does the writer want to go back to the hut?',
      choices: ['She wants to earn more money.', 'She misses the simple life there.', 'She likes getting up early.', 'Gerda has asked her to return.'], answers: ['B'],
      evidence: 'I miss the feeling of being somewhere simple', explanation: 'She says she does not miss the hard work, but she misses the simple feeling of the place.',
      distractors: 'She says she does not miss the early mornings, so C is wrong.', skill: 'Understanding opinion', drill: DRILL_DETAIL,
    },
  ]),
})

const gappedText = [
  'Last year I decided to start a book swap in my street. The idea was simple: people take a book they would like to read and leave one they have finished. I was tired of seeing good books lying unused on my shelves, and I thought my neighbours might feel the same.',
  'The first problem was where to put it. I asked the owner of the shop on the corner if I could use a space beside his window. {{16}} He said I could, as long as the shelf did not block the door. My brother, who is good with wood, built a box with a small roof to keep the rain out.',
  'On the first Saturday, I put twenty of my own books inside and stuck a note on the front. {{17}} By the afternoon, a few people had stopped to look, and a boy of about ten took a book about sharks.',
  'I thought the shelf would be empty within a week, and I was ready to be disappointed. {{18}} People brought so many books that the box was full every morning. Some left children’s stories, some left cookery books, and one person even left a dictionary in Polish.',
  'Not everything was perfect. After a month, someone took the whole top shelf of novels, and during a storm some of the books got wet. {{19}} Now we check the shelf every Sunday and take out anything that is damaged.',
  'The best thing is that I now know my neighbours much better. {{20}} Last month an old lady I had never met told me she had been reading the same kind of detective stories for fifty years, and she brought me a bag full of them.',
].join('\n\n')

const gappedOptions = [
  'It said, “Take one, leave one, and please be kind to the books.”',
  'Many people now prefer to read books on a tablet.',
  'That taught us that we needed to look after it more carefully.',
  'I was a little nervous, because we had only ever said hello to each other.',
  'The police later asked me to move it somewhere else.',
  'People often stop to talk about what they have just found.',
  'I wanted to put it in my garden at first, but it was too far from the road.',
  'In fact, the opposite happened.',
]

const gapped: Unit = levelUnit('b1', 'reading', 4, 'Five sentences have been removed from the article. Choose the correct sentence (A–H) for each gap. There are three extra sentences.', {
  passages: [{ label: 'The street book swap', text: gappedText }],
  questions: rows('b1', 'reading', 4, [
    {
      prompt: 'Gap 16', choices: gappedOptions, answers: ['D'],
      evidence: 'He said I could, as long as the shelf did not block the door.', explanation: 'The writer asks the shop owner for a space, and the missing sentence shows how she felt when she asked. “He” in the next sentence then refers to the owner.',
      distractors: 'G does not fit because “He” would have no clear meaning after a sentence about her garden.', skill: 'Text structure', drill: DRILL_GAP,
    },
    {
      prompt: 'Gap 17', choices: gappedOptions, answers: ['A'],
      evidence: 'stuck a note on the front.', explanation: '“It said” refers to the note that the writer stuck on the front of the box.',
      distractors: 'None of the other sentences refers to a note.', skill: 'Reference words', drill: DRILL_GAP,
    },
    {
      prompt: 'Gap 18', choices: gappedOptions, answers: ['H'],
      evidence: 'People brought so many books that the box was full every morning.', explanation: 'The writer expected an empty shelf, but “the opposite happened”, so the box was full.',
      distractors: 'The other sentences do not connect the expectation with the result.', skill: 'Linking ideas', drill: DRILL_GAP,
    },
    {
      prompt: 'Gap 19', choices: gappedOptions, answers: ['C'],
      evidence: 'Now we check the shelf every Sunday', explanation: 'After the problems with the books, “That taught us” explains why they now check the shelf every Sunday.',
      distractors: 'B and E introduce new ideas that are not connected to the problems or the Sunday checks.', skill: 'Cause and result', drill: DRILL_GAP,
    },
    {
      prompt: 'Gap 20', choices: gappedOptions, answers: ['F'],
      evidence: 'Last month an old lady I had never met', explanation: 'The sentence about talking to neighbours is followed by an example of a conversation with an old lady.',
      distractors: 'The other sentences do not talk about neighbours.', skill: 'Text structure', drill: DRILL_GAP,
    },
  ]),
})

const mcCloze: Unit = levelUnit('b1', 'reading', 5, 'Read the text and choose the correct word for each gap (A, B, C or D).', {
  passages: [{ label: 'A weekend by the sea', text: 'Last month my friends and I {{21}} a weekend at the seaside. We took the train, which was cheaper {{22}} going by car. When we arrived, the weather was terrible, so we decided to visit the museum. Nobody {{23}} us that it was closed on Mondays! Instead, we found a small café, sat down and {{24}} two hot chocolates while we waited for the rain to stop.\n\nIn the afternoon, the sun came out and we walked along the beach for hours. There was hardly {{25}} there, so it was very quiet. It was one of the best weekends I have ever had, and I’m looking forward {{26}} going back next year.' }],
  questions: rows('b1', 'reading', 5, [
    { prompt: 'Gap 21', choices: ['made', 'spent', 'stayed', 'took'], answers: ['B'], evidence: 'spent a weekend at the seaside', explanation: 'We “spend” time somewhere, so “spent a weekend” is correct.', distractors: '“Stayed” needs “for”, and “took” does not collocate with “a weekend”.', skill: 'Vocabulary', drill: 'Write two more sentences with “spend” and a period of time.' },
    { prompt: 'Gap 22', choices: ['than', 'that', 'as', 'from'], answers: ['A'], evidence: 'cheaper than going by car', explanation: 'After a comparative adjective such as “cheaper” we use “than”.', distractors: '“As” is used in “as cheap as”.', skill: 'Grammar', drill: 'Make three comparisons using “than”.' },
    { prompt: 'Gap 23', choices: ['said', 'told', 'spoke', 'talked'], answers: ['B'], evidence: 'Nobody told us that it was closed', explanation: '“Tell” is followed by a person (“told us”). “Said” would need “said to us”.', distractors: '“Spoke” and “talked” need a preposition and are not used with “that”.', skill: 'Grammar', drill: 'Complete: “She told me …” and “She said …” with your own ideas.' },
    { prompt: 'Gap 24', choices: ['asked', 'ordered', 'wanted', 'served'], answers: ['B'], evidence: 'ordered two hot chocolates', explanation: 'In a café, customers “order” drinks.', distractors: '“Served” is what the waiter does, not the customers.', skill: 'Vocabulary', drill: 'Write a short conversation in a café using “order”.' },
    { prompt: 'Gap 25', choices: ['nobody', 'anybody', 'somebody', 'everybody'], answers: ['B'], evidence: 'There was hardly anybody there', explanation: '“Hardly” already has a negative meaning, so we use “anybody”.', distractors: '“Nobody” would make a double negative.', skill: 'Grammar', drill: 'Write two sentences with “hardly anybody” and “hardly anything”.' },
    { prompt: 'Gap 26', choices: ['for', 'to', 'at', 'about'], answers: ['B'], evidence: 'looking forward to going back', explanation: 'The fixed expression is “look forward to” followed by an -ing form.', distractors: 'No other preposition is used with “look forward”.', skill: 'Fixed expressions', drill: 'Complete: “I’m looking forward to …” in three different ways.' },
  ]),
})

const openCloze: Unit = levelUnit('b1', 'reading', 6, 'Read the text and write one word in each gap.', {
  passages: [{ label: 'A walk and a cooking class', text: 'My name is Carla and I have {{27}} in a small town near the coast all my life. I get up at seven, {{28}} I have time to walk on the beach before work. I have been doing this for ten years, but I never get tired {{29}} it. If the weather is bad, I stay at home and read a book instead.\n\nAt the weekend, I usually meet my friends in the town centre. We often go {{30}} a coffee and talk about our week. Last Saturday we decided to try something different and went to a cooking class. The teacher showed us how to make pasta, {{31}} was something none of us had done before. It was much easier {{32}} I had expected.' }],
  questions: rows('b1', 'reading', 6, [
    { prompt: 'Gap 27', answers: ['lived'], evidence: 'have lived in a small town near the coast all my life', explanation: 'The present perfect “have lived” goes with “all my life”.', distractors: '', skill: 'Verb forms', drill: 'Write three sentences with “have lived” and “for” or “since”.' },
    { prompt: 'Gap 28', answers: ['so'], evidence: 'I get up at seven, so I have time to walk', explanation: '“So” introduces the result of getting up early.', distractors: '', skill: 'Linking words', drill: 'Join two ideas with “so”: one cause and one result.' },
    { prompt: 'Gap 29', answers: ['of'], evidence: 'I never get tired of it', explanation: 'The adjective “tired” is followed by “of”.', distractors: '', skill: 'Prepositions', drill: 'Make a list of adjectives followed by “of”.' },
    { prompt: 'Gap 30', answers: ['for'], evidence: 'We often go for a coffee', explanation: '“Go for a coffee” means to go out to have one.', distractors: '', skill: 'Fixed expressions', drill: 'Write two more phrases with “go for a …”.' },
    { prompt: 'Gap 31', answers: ['which'], evidence: 'how to make pasta, which was something none of us had done before', explanation: '“Which” refers to the whole idea in the first part of the sentence.', distractors: '', skill: 'Relative pronouns', drill: 'Write a sentence with a comma and “which” to comment on a whole idea.' },
    { prompt: 'Gap 32', answers: ['than'], evidence: 'much easier than I had expected', explanation: 'After the comparative “easier” we use “than”.', distractors: '', skill: 'Comparatives', drill: 'Complete: “It was more … than I expected” in three ways.' },
  ]),
})

export const readingDemo: Unit[] = [shortTexts, matching, longText, gapped, mcCloze, openCloze]
