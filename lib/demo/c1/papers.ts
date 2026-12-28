import type { Unit, WritingTask } from '../../exam'
import { clip, demoPhoto, levelUnit, rows, type Row } from '../build'

const L = 'c1' as const

type Listen = { prompt: string; choices?: string[]; answers: string[]; evidence: string; explanation: string; skill: string; distractors?: string; clip: string }
const listen = (items: Listen[]): Row[] => items.map(item => ({
  ...item, drill: 'Listen again. Write down the exact clue and rephrase it before answering.',
}))

// ---------------------------------------------------------------- Listening
const extracts = [
  clip('extract-1', [
    [1, 'So, how do you think it went? Be honest.'],
    [0, 'Honestly? The first ten minutes were a little stiff, but you recovered brilliantly once you stopped reading from your notes.'],
    [1, 'I know. I’d rehearsed every slide, and then the projector failed and I had no choice but to improvise. Funnily enough, that’s when people started to listen. I’d been dreading the question session, but it turned out to be the best part.'],
    [0, 'There was that man in the front row who kept pressing you on the figures.'],
    [1, 'Yes, and I was waiting to be flattened, but he just wanted to know where I’d found the data. I think he was impressed rather than hostile.'],
    [0, 'Next time, why not plan to leave the slides out altogether? You clearly speak better without them, and the audience seemed to agree.'],
    [1, 'That’s a thought, though I’d feel exposed without anything behind me. Perhaps I’ll try it with a smaller group first.'],
    [0, 'Sensible. Start with the team meeting on Monday.'],
  ]),
  clip('extract-2', [
    [0, 'Did you see the adaptation of that novel everyone’s been raving about?'],
    [1, 'I did, on Saturday. I’d read the book twice, so I went in with fairly high expectations, and I came out feeling rather flat.'],
    [0, 'Really? I thought the cinematography was extraordinary, and the actor playing the father was far better than I expected.'],
    [1, 'He was good, I’ll give you that. My problem is that they’ve turned a book about silence into a film where somebody explains every feeling out loud. In the novel you’re left to work things out for yourself, and that’s what made it so unsettling.'],
    [0, 'I see what you mean, but a film can’t live inside a character’s head the way a novel can. They had to find a different way in.'],
    [1, 'Perhaps. I’d have settled for fewer words, though. They could have trusted the audience a bit more.'],
    [0, 'Well, we’ll have to agree to differ. Though I’d gladly see it again, which is more than I can say for most films.'],
  ]),
  clip('extract-3', [
    [1, 'Have you decided about the offer from the Lisbon office?'],
    [0, 'Not yet. On paper, it’s everything I wanted: a bigger team, a pay rise, and a proper say in which projects we take on. But whenever I picture myself actually going, I feel strangely reluctant.'],
    [1, 'Is it the move itself?'],
    [0, 'Partly. I’ve only just got to know my neighbours, and my sister’s expecting a baby in the spring. But if I’m honest, what really bothers me is that I’d be leaving just as our project here begins to take shape. I’ve spent two years on it.'],
    [1, 'Then surely that’s your answer?'],
    [0, 'That’s what my head says, but my manager told me this kind of offer rarely comes round twice, and I don’t want to look back in ten years and wonder.'],
    [1, 'Well, you could ask whether they’d let you start in the autumn. That would give you time to finish your current work and still go.'],
    [0, 'I hadn’t thought of that. It’s worth a try. The worst they can say is no.'],
  ]),
]
const l1 = rows(L, 'listening', 1, listen([
  { clip: 'extract-1', prompt: 'What surprised the man about the question session?', choices: ['It was less hostile than he had feared.', 'It lasted longer than had been planned.', 'It was dominated by one person.'], answers: ['A'], evidence: 'he just wanted to know where I’d found the data', explanation: 'He expected to be attacked but the questioner was simply interested in his sources.', distractors: 'The man in the front row did press him, but not in a hostile way, so C is wrong.', skill: 'Identifying feelings and attitude' },
  { clip: 'extract-1', prompt: 'What does the woman recommend the man should do?', choices: ['Rehearse more thoroughly', 'Give a talk without using slides', 'Choose a smaller venue'], answers: ['B'], evidence: 'why not plan to leave the slides out altogether', explanation: 'She suggests dropping the slides because he speaks better without them.', distractors: 'The man mentions a smaller group himself, as a first step, but the woman does not recommend it.', skill: 'Identifying suggestions' },
  { clip: 'extract-2', prompt: 'What disappoints the man about the film?', choices: ['The performance of the main actor', 'The way the story is explained too much', 'The change to the ending of the novel'], answers: ['B'], evidence: 'somebody explains every feeling out loud', explanation: 'He dislikes the way the film spells out what the novel left unsaid.', distractors: 'He admits the actor was good, and the ending is never discussed.', skill: 'Identifying opinions' },
  { clip: 'extract-2', prompt: 'What is the woman’s opinion of the film?', choices: ['It improves on the novel.', 'Some changes to the novel were unavoidable.', 'It does not deserve a second viewing.'], answers: ['B'], evidence: 'a film can’t live inside a character’s head the way a novel can', explanation: 'She argues that a film has to find a different way of telling the story.', distractors: 'She does not claim the film is better, and she says she would see it again.', skill: 'Identifying opinions' },
  { clip: 'extract-3', prompt: 'What is the woman’s main reason for hesitating?', choices: ['She would miss her family and friends.', 'She would have to leave a project unfinished.', 'She doubts that she would be given enough responsibility.'], answers: ['B'], evidence: 'what really bothers me is that I’d be leaving just as our project here begins to take shape', explanation: 'Her family and neighbours are mentioned, but she says the project is what really bothers her.', distractors: 'The new job offers a proper say in decisions, so C is the opposite.', skill: 'Distinguishing main reasons' },
  { clip: 'extract-3', prompt: 'What does the man suggest?', choices: ['Asking for a delay to the start date', 'Turning the offer down', 'Asking for a higher salary'], answers: ['A'], evidence: 'you could ask whether they’d let you start in the autumn', explanation: 'He suggests negotiating a later start so that she can finish her work.', distractors: 'He hints at B earlier (“surely that’s your answer?”) but then offers an alternative.', skill: 'Identifying suggestions' },
]))

const talk = clip('talk', [
  [0, 'Good evening, everyone, and thank you for coming to this talk on the Kelmarsh Dark Sky Reserve. I’m an astronomer by training, but for the last six years I’ve worked mainly as a campaigner, and I’d like to explain how a quiet corner of the moorland came to be officially recognised as one of the darkest places in the country. It began, rather unexpectedly, with a survey of moths. In 2016, a group of ecologists noticed that the number of moths on the moor was falling steeply, and the most likely culprit seemed to be the glow of artificial lighting from the nearby town. That finding made people ask what else the light was doing, and it was a retired schoolteacher called Ruth Feldman who suggested that we measure the sky itself.'],
  [0, 'Measuring darkness is harder than it sounds. We used a small handheld meter that records the brightness of the sky straight overhead, and volunteers took readings at forty sites, always on nights without a moon. The first results were disappointing. Several of the best sites turned out to be contaminated by a single source, a floodlit car park at a garden centre eight kilometres away. The owners, to their credit, agreed to fit shields to the lamps and switch them off at ten o’clock, and within a month our readings had improved by almost a third. That small success gave us the confidence to approach the council.'],
  [0, 'The council was cautious at first. Councillors worried that dimmer streets would make people feel less safe, and I won’t pretend that the concern was unreasonable. We therefore proposed a trial, in one village, where the old white lamps would be replaced by warmer, amber ones that point downwards and can be dimmed after midnight. Crucially, we asked residents to judge the result. After six months, a questionnaire showed that most people hardly noticed the change, and the number of reported incidents had not risen at all. The village’s electricity bill, meanwhile, fell by around forty per cent.'],
  [0, 'Applying for official status was a longer process than any of us expected. The assessors insisted on two years of readings, a lighting management plan and, which surprised me, a programme of public events. So we organised stargazing evenings, and these have turned out to be the most rewarding part of the work. Last winter, nearly three hundred people came to watch a meteor shower, many of them with children, and a good number had never seen the Milky Way before. I’ll never forget the silence when the cloud cleared. It has also been good for local business: two of the village pubs now offer a special rate for guests who book a star night, and the farm shop sells hot chocolate from a van in the field.'],
  [0, 'What would I say to anyone thinking of starting something similar? First, don’t begin with the law. Begin with something people can see for themselves, like the moths or the sky, because evidence persuades more reliably than argument. Second, recruit local people early, particularly those who might object. And third, be patient. The reserve took seven years from the first survey to formal recognition, and we’re still learning. Our next project is to work with the schools so that pupils can build their own meters, and we’re hoping that the first results will be published on our website in the spring. Thank you.'],
])
const gapFill = (prompt: string, answers: string[], evidence: string, explanation: string): Listen => ({
  clip: 'talk', prompt, answers, evidence, explanation, skill: 'Listening for specific information',
})
const l2 = rows(L, 'listening', 2, listen([
  gapFill('Ecologists first became concerned when they noticed a fall in the number of ______ on the moor.', ['moths', 'moth'], 'the number of moths on the moor was falling steeply', 'The survey of moths started the campaign.'),
  gapFill('The idea of measuring the sky itself came from a retired ______.', ['schoolteacher', 'teacher', 'school teacher'], 'a retired schoolteacher called Ruth Feldman', 'The speaker names the retired teacher who proposed the measurements.'),
  gapFill('The most troublesome source of light was the floodlit ______ of a garden centre.', ['car park', 'carpark'], 'a floodlit car park at a garden centre', 'A single car park contaminated several of the best sites.'),
  gapFill('In the trial village, the old white lamps were replaced with ______ ones.', ['amber'], 'replaced by warmer, amber ones', 'The new lamps are amber, warmer and pointing downwards.'),
  gapFill('The trial reduced the village’s electricity bill by about ______ per cent.', ['forty', '40'], 'fell by around forty per cent', 'The bill fell by about forty per cent.'),
  gapFill('The assessors also insisted on a programme of public ______.', ['events', 'stargazing events'], 'a programme of public events', 'The assessors required public events as well as readings.'),
  gapFill('Many of the visitors to the meteor shower had never seen the ______ before.', ['milky way', 'the milky way'], 'had never seen the Milky Way before', 'A good number of visitors saw the Milky Way for the first time.'),
  gapFill('The next project involves pupils building their own ______.', ['meters', 'light meters', 'meter', 'light meter'], 'build their own meters', 'The speaker describes a plan with local schools to build meters.'),
]))

const interview = clip('interview', [
  [1, 'My guest today is Callum Reid, a sound recordist who has spent twenty years capturing the noises of the natural world for documentaries. Callum, most people think of filming as a visual business. How did you end up in sound?'],
  [0, 'By accident, really. I trained as a cameraman, and on my first job abroad the sound recordist fell ill, so I was handed the microphone. I assumed it would be a dull stopgap. But within an hour I realised I was hearing the place in a way I never had before, and I never went back to the camera. I think what hooked me was how much of a scene’s atmosphere comes through the ears.'],
  [1, 'Your work often takes you to very remote places. What’s the greatest challenge?'],
  [0, 'People expect me to say the cold or the isolation, and they’re certainly not easy. But the real difficulty is that silence barely exists. When I recorded in a desert last year, I was ready for hours of stillness, and instead there was a faint hum from a pipeline fifty kilometres away that ruined every take. So much of my job is waiting, sometimes for days, for a brief gap in the noise that humans have made.'],
  [1, 'Do you ever record sounds that are surprising?'],
  [0, 'All the time. The classic example is the sound of a glacier. You’d imagine it as a dramatic crack, like thunder, but what you mostly get is a low, continuous creaking, almost like a ship at anchor. When I played the recording to the director, she was disappointed, because it didn’t match what the audience expects glaciers to sound like. We ended up adding nothing, but we did argue about it for a week.'],
  [1, 'That raises an interesting question. Is a documentary soundtrack ever completely natural?'],
  [0, 'Honestly, no, and I’m uncomfortable when people claim otherwise. Footsteps in snow, for instance, are almost never recorded on location, because the wind swamps them. A specialist in the studio re-creates them, usually with cornflour in a leather pouch. I don’t think that’s dishonest, as long as the result is faithful to what the viewer would have heard if they had been standing there. Where I draw the line is inventing a sound that never existed, such as adding a bird call to make a forest feel livelier.'],
  [1, 'You’ve said that audiences have become more sensitive to sound. What do you mean?'],
  [0, 'Years ago, if the picture was good, people forgave poor audio. Now, with decent headphones and speakers, they’re quick to notice a badly matched sound, even if they couldn’t say what’s wrong. They just feel that something is off. I find that encouraging, because it means that careful work is rewarded, though it also leaves much less room for shortcuts.'],
  [1, 'Finally, what advice would you give to someone who wants to do your job?'],
  [0, 'Spend a week with your eyes closed, metaphorically, wherever you live. Sit in a park or on a station platform and write down everything you hear. Most people are astonished at how much they’ve been filtering out. The equipment can be learnt in an afternoon. What can’t be taught quickly is the habit of listening, and that, more than any gadget, is what employers look for.'],
])
const l3 = rows(L, 'listening', 3, listen([
  { clip: 'interview', prompt: 'How did Callum come to work as a sound recordist?', choices: ['He found camera work tedious.', 'He took over from a colleague and enjoyed it.', 'A colleague praised his hearing.', 'He wanted a job that involved travel.'], answers: ['B'], evidence: 'the sound recordist fell ill, so I was handed the microphone', explanation: 'He stood in for an ill colleague and found that he preferred the work.', distractors: 'He trained as a cameraman but never says the job was tedious.', skill: 'Identifying reasons' },
  { clip: 'interview', prompt: 'What does Callum find hardest about recording in remote places?', choices: ['The extreme weather', 'The feeling of loneliness', 'Finding places without human noise', 'Persuading the crew to keep still'], answers: ['C'], evidence: 'the real difficulty is that silence barely exists', explanation: 'He says the weather and isolation are not easy, but the real difficulty is human noise.', distractors: 'A and B are mentioned and dismissed (“certainly not easy”) as secondary.', skill: 'Distinguishing main points' },
  { clip: 'interview', prompt: 'What does Callum say about the sound of the glacier?', choices: ['It was less dramatic than viewers might expect.', 'It matched what the director wanted.', 'It was too quiet to record usefully.', 'It was improved in the studio.'], answers: ['A'], evidence: 'it didn’t match what the audience expects glaciers to sound like', explanation: 'The creaking was not the dramatic crack the audience expects.', distractors: 'The director was disappointed and nothing was added in the studio.', skill: 'Understanding detail' },
  { clip: 'interview', prompt: 'What is Callum’s view of re-creating sounds in a studio?', choices: ['It should be avoided in wildlife films.', 'It is justified only when location recording is unsafe.', 'It is dishonest unless viewers are told about it.', 'It is acceptable if the result is true to real experience.'], answers: ['D'], evidence: 'as long as the result is faithful to what the viewer would have heard', explanation: 'He accepts re-creation provided it is faithful, but not invention.', distractors: 'He draws the line at inventing sounds, which is different from A.', skill: 'Identifying attitude' },
  { clip: 'interview', prompt: 'What does Callum say about modern audiences?', choices: ['They are impatient with documentaries that use narration.', 'They notice poor sound even when they cannot say why.', 'They prefer good sound to good pictures.', 'They expect more music in documentaries.'], answers: ['B'], evidence: 'they’re quick to notice a badly matched sound, even if they couldn’t say what’s wrong', explanation: 'Audiences sense that something is wrong without being able to identify it.', distractors: 'Pictures and sound are compared only in the sense that poor audio used to be forgiven.', skill: 'Understanding opinion' },
  { clip: 'interview', prompt: 'What advice does Callum give to would-be sound recordists?', choices: ['Practise paying close attention to everyday sounds.', 'Master the equipment before anything else.', 'Begin by working as a camera operator.', 'Take a trip to a remote place.'], answers: ['A'], evidence: 'write down everything you hear', explanation: 'He recommends spending time listening and noting everything you hear.', distractors: 'He says the equipment can be learnt in an afternoon.', skill: 'Identifying advice' },
]))

const speakerClips = [
  clip('speaker-1', [
    [0, 'When we sold our flat in the city, the money we got went a long way in the countryside. Honestly, that was the whole point: we’d spent a decade renting rooms the size of cupboards and I’d had enough of handing over half my salary every month.'],
    [0, 'I’d expected to spend the first year feeling like an outsider, but within a couple of months I knew the baker, the postwoman and half the pub. I still can’t quite believe how quickly it happened. My mother says it’s because I’ve always been nosy.'],
  ]),
  clip('speaker-2', [
    [1, 'Our children used to spend their afternoons indoors because I wouldn’t let them out on the street, so when a house came up near a village green, I didn’t hesitate. They now cycle to school on their own and come home muddy and happy, which I love.'],
    [1, 'What I didn’t foresee is how hard it would be to get anything done: the nearest doctor’s surgery is half an hour away, the bus runs twice a day and the broadband is hopeless. I keep writing letters to the council.'],
  ]),
  clip('speaker-3', [
    [2, 'After a long illness, my doctor told me bluntly that I couldn’t go on living the way I had, in a noisy flat above a busy road, working until all hours. A friend lent me her cottage for a month, and I stayed.'],
    [2, 'It took a while to get used to the quiet, but I wake up now without the dread I used to carry. I’ve even surprised myself by taking up gardening. I’m certainly not rich, but I feel as if a weight has been lifted.'],
  ]),
  clip('speaker-4', [
    [3, 'My father is eighty-four and lives alone, and after my third long drive in a month to check on him, I decided that it would be simpler to be a ten-minute walk away. My wife agreed, though she’s from a big city and hasn’t entirely forgiven me.'],
    [3, 'I can’t say whether we’ve done the right thing. Dad is delighted, but I find myself looking at property websites back in town almost every evening, and we’ve agreed to review the situation next summer.'],
  ]),
  clip('speaker-5', [
    [4, 'People think we gave up on the modern world, but it was more of an experiment. I wanted to know whether we could grow most of our own food and heat the house with wood we cut ourselves.'],
    [4, 'Four winters on, we’re almost there. I’d be lying if I said I never miss my old friends, but when I look at the orchard I planted from bare sticks, I think I wouldn’t swap it for anything.'],
  ]),
]
const reasons = ['To be close to an elderly relative', 'To escape the high cost of city housing', 'To find space for a favourite hobby', 'To live more self-sufficiently', 'To give their children more independence', 'To take up a new job', 'To follow medical advice', 'To move in with a partner']
const feelings = ['Relieved that life is less stressful', 'Frustrated by the lack of local services', 'Surprised by how quickly they settled in', 'Unsure that the move was right', 'Lonely without old friends', 'Proud of what they have achieved', 'Amused by local customs', 'Worried about the cost of living']
const one = (n: number, answer: string, evidence: string, explanation: string): Listen => ({
  clip: 'speaker-' + n, prompt: 'Speaker ' + n, choices: reasons, answers: [answer], evidence, explanation, skill: 'Identifying reasons',
})
const two = (n: number, answer: string, evidence: string, explanation: string): Listen => ({
  clip: 'speaker-' + n, prompt: 'Speaker ' + n, choices: feelings, answers: [answer], evidence, explanation, skill: 'Identifying feelings',
})
const l4 = rows(L, 'listening', 4, listen([
  one(1, 'B', 'I’d had enough of handing over half my salary every month', 'He moved because renting in the city was too expensive.'),
  one(2, 'E', 'I wouldn’t let them out on the street', 'She moved so that the children could be out on their own.'),
  one(3, 'G', 'my doctor told me bluntly that I couldn’t go on living the way I had', 'Her doctor advised a change of lifestyle after a long illness.'),
  one(4, 'A', 'it would be simpler to be a ten-minute walk away', 'He moved to be near his elderly father.'),
  one(5, 'D', 'I wanted to know whether we could grow most of our own food', 'The speaker wanted to try living on what they produced themselves.'),
  two(1, 'C', 'I still can’t quite believe how quickly it happened', 'He cannot believe how fast he got to know people.'),
  two(2, 'B', 'the nearest doctor’s surgery is half an hour away', 'She lists the poor services and has complained to the council.'),
  two(3, 'A', 'I feel as if a weight has been lifted', 'She is relieved that life is calmer.'),
  two(4, 'D', 'I can’t say whether we’ve done the right thing', 'He is not sure the move was right.'),
  two(5, 'F', 'when I look at the orchard I planted from bare sticks', 'The speaker feels pride in the orchard and food they grow.'),
]))

export const listeningDemo: Unit[] = [
  levelUnit(L, 'listening', 1, 'You will hear three different extracts. For questions 1–6, choose the answer (A, B or C) which fits best according to what you hear. There are two questions for each extract.', { clips: extracts, questions: l1 }),
  levelUnit(L, 'listening', 2, 'You will hear a talk about a dark sky reserve. For questions 7–14, complete the sentences with a word or short phrase.', { clips: [talk], questions: l2 }),
  levelUnit(L, 'listening', 3, 'You will hear an interview with a sound recordist called Callum Reid. For questions 15–20, choose the answer (A, B, C or D) which fits best according to what you hear.', { clips: [interview], questions: l3 }),
  levelUnit(L, 'listening', 4, 'You will hear five people talking about why they moved from the city to the countryside. Task One, questions 21–25: choose from the list (A–H) why each speaker moved. Task Two, questions 26–30: choose from the list (A–H) how each speaker feels about it now. Use each letter only once in each task. There are three extra letters in each task.', { clips: speakerClips, questions: l4 }),
]

// ------------------------------------------------------------------ Writing
const essay: WritingTask = {
  id: 'essay', genre: 'Essay', title: 'Making cities better places to live',
  prompt: 'Cities around the world are trying to improve everyday life for the people who live in them. In your English class you have been discussing which changes would make the biggest difference. Your tutor has asked you to write an essay. Discuss TWO of the areas below. Explain which you think is more important for the future of cities and give reasons in support of your opinion.',
  points: ['Public transport and traffic', 'Parks and green spaces', 'Affordable housing'],
}
export const writingDemo: Unit[] = [
  levelUnit(L, 'writing', 1, 'Write your essay in 220–260 words in an appropriate style.', { writing: [essay] }),
  levelUnit(L, 'writing', 2, 'Choose one of the tasks below and write your answer in 220–260 words in an appropriate style.', { writing: [
    { id: 'proposal', genre: 'Proposal', title: 'The old railway station', prompt: 'Your town council plans to turn a disused railway station into a place for the community. The council has invited residents to submit proposals. Write a proposal for the council. Suggest what the building should be used for, explain why it would suit the town’s residents and say how the council could cover the running costs.', points: ['Suggest how the building should be used', 'Explain why it would suit local residents', 'Recommend how the running costs could be met'] },
    { id: 'report', genre: 'Report', title: 'Preparing for exams', prompt: 'The director of the language school where you study wants to improve the way students prepare for their exams. You have been asked to write a report for the director. Evaluate the support that students currently receive, identify the main difficulties and recommend improvements.', points: ['Evaluate the current support', 'Identify the main difficulties for students', 'Recommend practical improvements'] },
    { id: 'review', genre: 'Review', title: 'A different view', prompt: 'A cultural magazine has invited readers to review a book, film, exhibition or performance that changed the way they see an everyday subject. Write a review for the magazine. Describe what you saw or read, evaluate its strengths and weaknesses and say whether you would recommend it and to whom.', points: ['Describe the book, film, exhibition or performance', 'Evaluate its strengths and weaknesses', 'Say whether you would recommend it and to whom'] },
  ] }),
]

// ----------------------------------------------------------------- Speaking
export const speakingDemo: Unit[] = [
  levelUnit(L, 'speaking', 1, 'Answer the examiner’s questions about yourself.', { speaking: {
    question: 'Where are you from, and what do you enjoy most about living there?', followUp: '', photos: [], visuals: [], ideas: [],
    questions: ['How do you usually spend your weekends?', 'Is there anything about your daily routine that you would like to change?', 'Tell me about a place you have visited that made a strong impression on you.'], decision: '',
  } }),
  levelUnit(L, 'speaking', 2, 'Look at the first set of three photographs. Choose two of them and answer the question. You have one minute. Then listen to your partner and respond.', { speaking: {
    question: 'Why might the people have chosen to be here, and what might they be getting out of it?',
    followUp: 'Which of these journeys would you find the most stressful, and why?',
    photos: [
      'A group of adults rehearsing together in a community choir in a village hall',
      'Older and younger neighbours planting vegetables side by side on a shared allotment',
      'A group of friends leaning over a table, working out a clue together in an escape room',
      'Commuters standing close together on a crowded station platform at rush hour',
      'A woman cycling along a riverside path with a laptop bag on her back',
      'A man working on a laptop at a table seat on a train',
    ],
    visuals: [1, 2, 3, 4, 5, 6].map(number => demoPhoto(L, number)), ideas: [], questions: [],
    decision: 'How do you think the people feel about their journeys, and why might they have chosen to travel this way?',
  } }),
  levelUnit(L, 'speaking', 3, 'A local council wants to encourage more people to give some of their time to volunteering in the community. Look at the ideas below. Talk to your partner about how effective each idea might be, then decide which two the council should prioritise.', { speaking: {
    question: 'How effective might each of these ideas be in encouraging more people to volunteer in their community?',
    followUp: '', photos: [], visuals: [],
    ideas: ['Flexible short-term placements', 'Public recognition awards', 'Paid time off work', 'Social media campaigns', 'Volunteering as part of school'], questions: [],
    decision: 'Which two ideas should the council prioritise?',
  } }),
  levelUnit(L, 'speaking', 4, 'Discuss the questions in more depth with the examiner and your partner.', { speaking: {
    question: 'Some people say that giving time to the community is more valuable than giving money. What is your view?', followUp: '', photos: [], visuals: [], ideas: [],
    questions: ['To what extent should governments rely on volunteers to provide public services?', 'Why do some people find it hard to commit to regular voluntary work?', 'Do you think young people today are as community-minded as earlier generations?'], decision: '',
  } }),
]
