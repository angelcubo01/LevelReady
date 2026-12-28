import type { Unit } from '../../exam'
import { clip, demoPhoto, levelUnit, rows, type Row } from '../build'

const DRILL_LISTEN = 'Listen again. Write down the exact words that give the answer, then say them in a different way.'

type Item = [prompt: string, choices: string[], answer: string, cue: string, explanation: string, distractors: string, skill: string]
const choiceRows = (clipIds: string[], items: Item[]): Row[] => items.map(([prompt, choices, answer, cue, explanation, distractors, skill], index) => ({
  prompt, choices, answers: [answer], evidence: cue, explanation, distractors, skill, drill: DRILL_LISTEN, clip: clipIds[index] ?? clipIds[0],
}))

// Part 1: seven short extracts
const extracts = [
  clip('extract-1', [[0, 'I’ve just started a new job at a hotel near the airport. I thought the hardest part would be the early start, but I’ve got used to that already. What I find difficult is remembering the names of all the guests, because there are so many of them. My manager says it will get easier with time, and I really hope she’s right.']]),
  clip('extract-2', [
    [1, 'Have you booked the restaurant for Saturday? Let’s say seven o’clock.'],
    [0, 'Not yet. I phoned this morning, but the line was busy. Actually, half past seven would be better, because some of the others work late on Saturdays. I’ll try again after lunch.'],
    [1, 'Don’t worry, I can do it on my way home. Eight o’clock is too late for me, so I’ll ask for half past seven.'],
  ]),
  clip('extract-3', [[0, 'Hello, this is a message for Mr Brown from the Eastgate Dental Clinic. I’m afraid we have to move your appointment on Wednesday, because the dentist is ill. Could you come on Friday at ten o’clock instead? If that is not possible, please call us back and we’ll find another time. Thank you, and we’re sorry about the change.']]),
  clip('extract-4', [
    [0, 'It’s going to rain all weekend, so I don’t think we can go camping.'],
    [1, 'That’s a shame. I’d already bought a new tent. Could we stay with my aunt instead? She lives near the lake, and there’s a small cinema in the village.'],
    [0, 'Good idea, as long as she doesn’t mind. Shall I ask her?'],
    [1, 'I’ll phone her now.'],
  ]),
  clip('extract-5', [[0, 'I started learning the guitar six months ago. My sister showed me the first few songs, but now I take lessons online. I used to practise for an hour every evening, but I got bored and nearly gave up. Now I play for just twenty minutes a day, and I enjoy it much more than before.']]),
  clip('extract-6', [
    [0, 'Excuse me, I bought this jacket last week, but the zip is broken. Here’s my receipt.'],
    [1, 'I’m sorry about that. We don’t have the same jacket in your size at the moment. I can give you your money back, or you can choose something else from the shop.'],
    [0, 'I’d rather not choose now. I’ll take the money, please.'],
  ]),
  clip('extract-7', [[0, 'Good morning, passengers. The ten fifteen train to Manchester has been delayed by twenty minutes because of a problem with the signals. It will now leave from platform four instead of platform two. We are sorry for the delay. Please remember that there is no café on platform four, but you can buy drinks from the machine near the stairs.']]),
]
const extractItems: Item[] = [
  ['What does the speaker find difficult in her new job?', ['Getting up early', 'Remembering the guests’ names', 'Travelling to the airport'], 'B', 'remembering the names of all the guests', 'She says the early start is no longer a problem, but remembering the guests’ names is difficult.', 'A was a worry at first, but she has got used to it.', 'Identifying a problem'],
  ['What time will the speakers ask for a table?', ['Seven o’clock', 'Eight o’clock', 'Half past seven'], 'C', 'half past seven would be better', 'The first idea of seven o’clock is changed to half past seven. Eight o’clock is too late.', 'A is the first suggestion, but it is changed.', 'Following a change of plan'],
  ['Why is the clinic calling Mr Brown?', ['To change his appointment', 'To ask him for money', 'To remind him about a visit'], 'A', 'we have to move your appointment on Wednesday', 'The dentist is ill, so the clinic has to move the appointment.', 'He does not need a reminder, because the visit is being moved.', 'Identifying purpose'],
  ['What do the speakers decide to do at the weekend?', ['Buy a new tent', 'Stay with a relative', 'Go to the cinema'], 'B', 'Could we stay with my aunt instead?', 'They agree to stay with the aunt, near the lake.', 'The tent has already been bought. The cinema is only mentioned as something in the village.', 'Identifying a decision'],
  ['How long does the speaker practise the guitar now?', ['About twenty minutes a day', 'About an hour a day', 'Only at the weekend'], 'A', 'play for just twenty minutes a day', 'She used to practise for an hour, but now she plays for twenty minutes.', 'B was the old routine.', 'Recognising a change'],
  ['What does the customer want?', ['Her money back', 'A different jacket', 'A repair to the zip'], 'A', 'I’ll take the money, please', 'The assistant offers a refund or another item, and the customer chooses the money.', 'She says she would rather not choose another jacket.', 'Identifying a choice'],
  ['Where will the train to Manchester leave from?', ['Platform two', 'Platform three', 'Platform four'], 'C', 'leave from platform four', 'The train will now leave from platform four instead of platform two.', 'A is the old platform.', 'Listening for changes'],
]

// Part 2: six conversations
const dialogues = [
  clip('dialogue-1', [
    [0, 'Did you enjoy the film last night?'],
    [1, 'The story was good, but it was far too long, and I nearly fell asleep. The seats weren’t very comfortable either.'],
    [0, 'I thought the music was fantastic, though.'],
    [1, 'Yes, you’re right, that was the best part. I’d like to buy the songs. Do you know if they are online?'],
    [0, 'I think so. I’ll send you the name of the singer later.'],
  ]),
  clip('dialogue-2', [
    [0, 'How’s the new flat? Is it near your work?'],
    [1, 'It’s a bit further than my old one, about forty minutes by bus. But the flat is bigger and the rent is cheaper, so I don’t mind.'],
    [0, 'Have you thought about cycling to work?'],
    [1, 'I have, but there are so many hills around here. Maybe in the summer.'],
  ]),
  clip('dialogue-3', [
    [0, 'Are you coming to football practice tonight?'],
    [1, 'I don’t think so. I hurt my ankle on Sunday, and the doctor told me to rest for a week.'],
    [0, 'Oh no! Is it very painful?'],
    [1, 'Only when I walk down stairs. I’ll come and watch you play next week, though.'],
    [0, 'Great. Take care of it, and get well soon.'],
  ]),
  clip('dialogue-4', [
    [0, 'I’m trying to find a present for Dad’s birthday. He doesn’t need any more ties or socks.'],
    [1, 'What about tickets for a concert? He loves old rock music.'],
    [0, 'That’s a nice idea, but they cost a lot. Last year I gave him a book about gardening, and he really liked it.'],
    [1, 'Then buy him another one. There’s a big shop on Queen Street where all the books are half price this week.'],
  ]),
  clip('dialogue-5', [
    [0, 'Hi, Jack. Are you going to the study group tomorrow?'],
    [1, 'I’d like to, but I have to work until five. When does it start?'],
    [0, 'At four, but it usually lasts until seven, so you could join us later.'],
    [1, 'That sounds good. Which room is it in?'],
    [0, 'The library, on the second floor.'],
  ]),
  clip('dialogue-6', [
    [0, 'Are you ready to order?'],
    [1, 'Yes, I’d like the fish, please. Does it come with chips?'],
    [0, 'It comes with rice or salad. Chips are an extra pound.'],
    [1, 'Then I’ll have the salad. And a glass of water, please.'],
    [0, 'Of course. It will be about fifteen minutes. Would you like some bread while you wait?'],
    [1, 'No, thank you. I’m fine.'],
  ]),
]
const dialogueItems: Item[] = [
  ['What do both speakers like about the film?', ['The story', 'The music', 'The seats'], 'B', 'I thought the music was fantastic', 'One speaker says the music was fantastic and the other agrees it was the best part.', 'The story was too long and the seats were uncomfortable.', 'Finding agreement'],
  ['Why is the speaker happy with the new flat?', ['It is closer to work.', 'It has a garden.', 'It costs less than the old one.'], 'C', 'the rent is cheaper', 'The flat is bigger and the rent is cheaper, even though it is further from work.', 'A is the opposite of what is said.', 'Identifying a reason'],
  ['Why can’t the speaker go to football practice?', ['An injury', 'Too much homework', 'A late shift at work'], 'A', 'I hurt my ankle on Sunday', 'The doctor told the speaker to rest after an ankle injury.', 'Nothing is said about homework or work.', 'Identifying a reason'],
  ['What will the speakers probably give Dad?', ['Concert tickets', 'A book', 'A tie'], 'B', 'Then buy him another one', 'Concert tickets cost too much, so they decide on another book, which is on sale.', 'A is suggested first but rejected because of the price.', 'Following a decision'],
  ['Where is the study group meeting?', ['In a classroom', 'In the café', 'In the library'], 'C', 'The library, on the second floor', 'The room is in the library, on the second floor.', 'The other places are not mentioned.', 'Listening for specific information'],
  ['What will the customer have with the fish?', ['A salad', 'Chips', 'Rice'], 'A', 'Then I’ll have the salad', 'Chips cost extra, so the customer chooses the salad.', 'B costs an extra pound and C is not chosen.', 'Identifying a choice'],
]

// Part 3: a talk
const talk = clip('talk', [
  [0, 'Good evening, everyone, and welcome to the Riverside Sailing Club. My name is Tony and I’m the club leader. I’d like to tell you a little about how we work, so that you know what to expect over the coming months.'],
  [0, 'The club was started in 1998 by a small group of friends who wanted to teach young people to sail. At first there were only three boats and one old shed. Today we have twenty boats, a clubhouse with a kitchen, and more than two hundred members. Many of them come from different towns, which is wonderful.'],
  [0, 'Lessons for beginners take place on Saturday afternoons, from two o’clock until five. You don’t need to have any experience, but you do need to be able to swim. Before you join us, we will ask you to show our instructor that you can swim fifty metres. This is for safety, and it only takes a few minutes.'],
  [0, 'What should you wear? The weather on the lake can change very quickly, so please bring a waterproof jacket every week, even if the sun is shining. We have life jackets, so you don’t need to buy one, but you will need shoes that can get wet. Many people also bring a spare pair of dry socks, and I would recommend that, too.'],
  [0, 'Now let’s talk about money. The monthly fee is forty pounds, and that includes the lessons, the use of the boats and a hot drink in the clubhouse after each session. If you are a student, you pay only half. You can pay at the desk, or you can set up a regular payment through our website.'],
  [0, 'Finally, I want to tell you about the highlight of our year. Every August we organise a camping trip to a beautiful island, where we sail during the day and cook together in the evening. Last year sixty members came, and everybody said it was the best weekend of the summer. I hope that you will join us. Now, does anyone have any questions?'],
])
const gapItems: Row[] = [
  { prompt: 'The Riverside Sailing Club was started in ______.', answers: ['1998', 'nineteen ninety-eight'], evidence: 'The club was started in 1998', explanation: 'The leader gives the year when the club was started.', skill: 'Listening for specific information', distractors: '' },
  { prompt: 'Lessons for beginners take place on ______ afternoons.', answers: ['saturday', 'saturdays'], evidence: 'take place on Saturday afternoons', explanation: 'Lessons are held on Saturday afternoons, from two until five.', skill: 'Listening for specific information', distractors: '' },
  { prompt: 'New members must show that they can ______ fifty metres.', answers: ['swim'], evidence: 'you can swim fifty metres', explanation: 'For safety, new members have to prove that they can swim fifty metres.', skill: 'Listening for requirements', distractors: '' },
  { prompt: 'Members should always bring a ______ to the lake.', answers: ['waterproof jacket', 'waterproof coat'], evidence: 'please bring a waterproof jacket every week', explanation: 'The weather changes quickly, so members need a waterproof jacket. Life jackets are provided.', skill: 'Listening for specific information', distractors: '' },
  { prompt: 'The monthly fee is ______ pounds.', answers: ['40', 'forty', '£40'], evidence: 'The monthly fee is forty pounds', explanation: 'The fee is forty pounds a month, and students pay half.', skill: 'Listening for numbers', distractors: '' },
  { prompt: 'Every August the club organises a ______ to an island.', answers: ['camping trip', 'camping weekend'], evidence: 'we organise a camping trip to a beautiful island', explanation: 'The highlight of the year is a camping trip to an island.', skill: 'Listening for specific information', distractors: '' },
].map(item => ({ ...item, drill: DRILL_LISTEN, clip: 'talk' }))

// Part 4: an interview
const interview = clip('interview', [
  [0, 'Today I’m talking to Nina Walker, who runs a small bakery called Warm Crust. Nina, welcome to the programme.'],
  [1, 'Thank you for inviting me.'],
  [0, 'Let’s start at the beginning. Did you always want to be a baker?'],
  [1, 'Not at all. I worked in an office for six years, and I was quite bored. I’d never thought about baking as a job. Then the company closed, and I suddenly had a lot of free time. I started making bread at home just to keep busy, and my neighbours began asking me to make some for them.'],
  [0, 'So you learned from your family?'],
  [1, 'No, my mother hardly ever cooked! I learned from videos on the internet and from a lot of mistakes. My first loaves were so hard that my brother said we could use them to build a wall.'],
  [0, 'What was the most difficult thing when you opened the shop?'],
  [1, 'People think it was money, but my uncle lent me enough to start. The real problem was getting up so early. I start at three in the morning, and for the first month I was so tired that I almost gave up. Now I go to bed at eight o’clock, like a child, and I feel fine.'],
  [0, 'And what do you enjoy most about the job?'],
  [1, 'That’s easy. I love it when a customer comes in and says that my bread reminds them of their childhood. It happens at least once a week, and it never stops making me happy. The money is not bad, but that’s not why I do it.'],
  [0, 'Where do you find your ideas for new kinds of bread?'],
  [1, 'Mostly when I travel. Last year I went to Greece for a holiday and I brought back a recipe for olive bread from a small village. I also ask my customers. One of them suggested adding apples to a loaf, and it became our most popular product.'],
  [0, 'Do you have any advice for people who would like to start their own business?'],
  [1, 'Start small. I made the mistake of buying lots of expensive equipment in the first month, and I hardly used any of it. If I started again, I would test my idea at a market for a few months before I rented a shop. And be patient. It takes time before people know you exist.'],
  [0, 'Thank you very much, Nina, and good luck with the bakery.'],
  [1, 'Thank you.'],
])
const interviewItems: Item[] = [
  ['Why did Nina start baking?', ['Her mother taught her to bake.', 'She had free time after her office closed.', 'Her neighbours asked her to open a shop.'], 'B', 'the company closed, and I suddenly had a lot of free time', 'She started baking at home because she lost her job and had free time.', 'C happened later. Her neighbours only asked for bread.', 'Identifying a reason'],
  ['How did Nina learn to bake?', ['She went to a baking course.', 'Her brother showed her.', 'She taught herself.'], 'C', 'I learned from videos on the internet and from a lot of mistakes', 'She learned from internet videos and her own mistakes.', 'Her mother hardly ever cooked, and her brother only made a joke.', 'Understanding detail'],
  ['What was the most difficult thing when she opened the shop?', ['Getting up very early', 'Finding enough money', 'Finding customers'], 'A', 'The real problem was getting up so early', 'People think money was the problem, but it was the early start.', 'B is what people expect, but her uncle lent her money.', 'Contrasting ideas'],
  ['What does Nina enjoy most about her work?', ['The money she earns', 'Meeting other bakers', 'Hearing that her bread brings back memories'], 'C', 'my bread reminds them of their childhood', 'She loves it when customers say that her bread reminds them of their childhood.', 'She says the money is not why she does it.', 'Understanding opinion'],
  ['Where did the idea for the olive bread come from?', ['A friend’s recipe', 'A holiday trip', 'A cooking programme'], 'B', 'I went to Greece for a holiday and I brought back a recipe for olive bread', 'She found the recipe on holiday in Greece.', 'The apple loaf was a customer’s idea, not the olive bread.', 'Distinguishing details'],
  ['What advice does Nina give?', ['Test the idea in a small way first.', 'Buy the best equipment at the start.', 'Open the shop in a busy street.'], 'A', 'I would test my idea at a market for a few months', 'She suggests trying the idea at a market before renting a shop.', 'B is the mistake she made herself.', 'Understanding advice'],
]

const part1Ids = extracts.map(item => item.id)
const part2Ids = dialogues.map(item => item.id)

export const listeningDemo: Unit[] = [
  levelUnit('b1', 'listening', 1, 'You will hear seven short recordings. For each one, choose the correct answer (A, B or C).',
    { clips: extracts, questions: rows('b1', 'listening', 1, choiceRows(part1Ids, extractItems)) }),
  levelUnit('b1', 'listening', 2, 'You will hear six short conversations. For each one, choose the correct answer (A, B or C).',
    { clips: dialogues, questions: rows('b1', 'listening', 2, choiceRows(part2Ids, dialogueItems)) }),
  levelUnit('b1', 'listening', 3, 'You will hear a talk at a sailing club. Complete each sentence with one, two or three words.',
    { clips: [talk], questions: rows('b1', 'listening', 3, gapItems) }),
  levelUnit('b1', 'listening', 4, 'You will hear an interview with a baker. For each question, choose the correct answer (A, B or C).',
    { clips: [interview], questions: rows('b1', 'listening', 4, choiceRows(['interview'], interviewItems)) }),
]

export const writingDemo: Unit[] = [
  levelUnit('b1', 'writing', 1, 'Read the email and the notes. Write your reply to Sam in about 100 words (80–120).', { writing: [{
    id: 'email', genre: 'Email', title: 'A reply to Sam',
    prompt: 'You have received this email from your English-speaking friend Sam.\n\n“Hi! Guess what? I’ve joined a gym near my house and I go there twice a week. I’ve also started playing tennis, but I’m not very good yet. What sports do you like? There’s a tennis competition at my club next month. Do you think I should enter? Write back soon! Sam”\n\nWrite an email to Sam. Use all the notes.',
    points: ['Say you are pleased about the gym', 'Tell Sam which sport you enjoy', 'Give advice about the competition', 'Suggest a day to play together'],
  }] }),
  levelUnit('b1', 'writing', 2, 'Choose one task and write 80–120 words.', { writing: [
    {
      id: 'article', genre: 'Article', title: 'My favourite place to relax',
      prompt: 'You see this announcement in an English-language magazine.\n\nArticles wanted: My favourite place to relax. Do you have a place where you like to go when you want to relax? Tell us about it! Write an article about your favourite place.',
      points: ['Say where the place is', 'Explain what you do there', 'Say why other people would like it'],
    },
    {
      id: 'story', genre: 'Story', title: 'The small box',
      prompt: 'Your English teacher has asked you to write a story. Your story must begin with this sentence:\n\n“When Maria opened the door, she saw a small box on the floor.”\n\nWrite your story.',
      points: ['Say what was inside the box', 'Say how the story ends'],
    },
  ] }),
]

export const speakingDemo: Unit[] = [
  levelUnit('b1', 'speaking', 1, 'Answer the examiner’s questions about yourself.', { speaking: {
    question: 'Where do you live, and do you like living there?', followUp: '', photos: [], visuals: [], ideas: [],
    questions: ['What do you usually do at the weekend?', 'Tell me about a person in your family.', 'What kind of food do you enjoy eating?'], decision: '',
  } }),
  levelUnit('b1', 'speaking', 2, 'Each of you has a different photograph. Describe yours for one minute, then listen to your partner.', { speaking: {
    question: 'Describe your photograph. What can you see?',
    followUp: '',
    photos: [
      'A man and a woman cooking together in a bright home kitchen, chopping vegetables and smiling at each other',
      'A group of friends having a picnic on the grass in a sunny park, sharing sandwiches and fruit from a blanket',
    ],
    visuals: [demoPhoto('b1', 1), demoPhoto('b1', 2)], ideas: [], questions: [],
    decision: 'Now your partner will describe their photograph. Listen carefully.',
  } }),
  levelUnit('b1', 'speaking', 3, 'A friend is coming to visit you for one day. Talk about the situation with your partner and decide together. You have fifteen seconds to read the ideas.', { speaking: {
    question: 'A friend is visiting for one day. What could you do together?',
    followUp: '', photos: [], visuals: [], ideas: ['Go to the beach', 'Visit a museum', 'Have a picnic in the park', 'Go shopping in town', 'See a film at the cinema'], questions: [],
    decision: 'Talk about the ideas, then decide which one would be the best for your friend.',
  } }),
  levelUnit('b1', 'speaking', 4, 'Talk about your likes, habits and opinions with the examiner and your partner.', { speaking: {
    question: 'What do you usually do to relax after a busy day?', followUp: '', photos: [], visuals: [], ideas: [],
    questions: ['Do you prefer spending time with friends or on your own? Why?', 'How much time do you spend using your phone every day?', 'What new hobby would you like to try in the future?'], decision: '',
  } }),
]
