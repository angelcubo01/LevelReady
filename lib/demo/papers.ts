import type { Clip, Question, Unit, WritingTask } from '../exam'
import { question, unit } from './reading'

function clip(id: string, lines: [number, string][]): Clip {
  return { id, lines: lines.map(([voice, text]) => ({ voice, text })) }
}

type ListeningRow = [string, string[], string[], string, string, string]
const shortClips = [
  clip('extract-1', [[0, 'At first I thought the evening pottery class would be a good way to get better at making things for the kitchen. The teacher did show us how to make bowls, but the thing that surprised me was how easily I stopped thinking about work. I normally check my messages constantly after dinner. For those two hours my hands were covered in clay and I didn’t once want to look at my phone. I’d go back just for that.']]),
  clip('extract-2', [[1, 'Shall we meet right at the entrance to the fair? The organiser said there will be signs all the way from the bus stop.'], [0, 'The signs are good, but the entrance gets crowded and we could miss each other. Why don’t we meet at the café across the road? It opens before the fair and we can stand outside if we don’t want to buy anything.'], [1, 'All right. I can get there at quarter to ten.'], [0, 'Good, that leaves us time to get across before it opens.']]),
  clip('extract-3', [[1, 'I’d seen photos of the exhibition online and thought I knew what to expect. Some of the things on the screen looked more dramatic than they did in the gallery, so I was thinking of leaving early. Then I began reading the cards that explained where the objects came from. A small boat that I had walked straight past turned out to have been used for delivering letters in winter. Without that background, I’d never have looked at it twice.']]),
  clip('extract-4', [[0, 'Do you think we should order new shelves? The wall in the spare room is long enough for two.'], [1, 'The ones we took down in the hall are still fine. I tried putting them up yesterday, but they stick out too far for the space under the window. We could shorten them, I suppose.'], [0, 'Or put both on the wall beside the door. That would be quicker.'], [1, 'Yes, let’s try that before we spend anything.']]),
  clip('extract-5', [[0, 'I thought teaching beginners to cook online would mean spending most of the time telling people what to do. In fact, a lot of them are watching from their own kitchens and they pause the lesson when they need extra time. What I find difficult is explaining what something should feel like if I can’t touch it. A piece of dough can look perfectly smooth on their screens and still be much too dry when they try to shape it.']]),
  clip('extract-6', [[1, 'For anybody cycling along the river this weekend, the new section beyond Willow Bridge is open. Please take care where it joins the old path. The temporary wooden surface can get slippery after rain, especially by the bend. There’s an alternative via Mill Lane, which adds about five minutes to the trip. The water fountain at the picnic area is also back in use. We’ll announce the date for replacing the wooden surface on our website.']]),
  clip('extract-7', [[0, 'Did you manage to finish the book before the meeting?'], [1, 'I did last night. At first I found it confusing that the author kept going back to the same event, each time from someone else’s point of view. But when I got to the end, I could finally see why one character had refused to explain herself.'], [0, 'I felt the same. I didn’t always know where I was in the story, yet the changes in perspective made the ending much more convincing.']]),
  clip('extract-8', [[1, 'When I was asked to redesign the entrance to the community theatre, I thought I’d be choosing paint and furniture. The first meeting was with people who already used the building. They explained that they sometimes couldn’t tell which performance a queue belonged to. We ended up moving the information board well away from the ticket counter so people could read it without blocking the door. A surprisingly small change made a lot more difference than new furniture would have.']]),
]
const p1Rows: ListeningRow[] = [
  ['What did the woman value most about the pottery class?', ['Making something useful', 'Taking a break from work', 'Learning to organise her time'], ['B'], 'I stopped thinking about work', 'What she valued most was switching off from work, although she also learned to make bowls.', 'Separating intentions from outcomes'],
  ['Where do the speakers agree to meet?', ['At the bus stop', 'At the entrance', 'Outside a café'], ['C'], 'meet at the café across the road', 'They agree on the café after ruling out the entrance.', 'Identifying the final decision'],
  ['What improved the man’s experience of the exhibition?', ['Finding out the stories behind the objects', 'Seeing familiar photographs in a different way', 'Spending more time looking at the largest exhibits'], ['A'], 'I began reading the cards that explained where the objects came from', 'The stories made him look at the objects again.', 'Identifying a cause'],
  ['What do the speakers decide to do?', ['Buy shorter shelves', 'Fit the existing shelves somewhere else', 'Cut down the shelves from the hall'], ['B'], 'put both on the wall beside the door', 'They keep their shelves and try a different wall.', 'Identifying agreement'],
  ['What problem does the cook mention?', ['People need different amounts of time.', 'Some people cannot follow the order of the steps.', 'It is difficult to describe the right texture at a distance.'], ['C'], 'explaining what something should feel like if I can’t touch it', 'The challenge is explaining how the dough should feel remotely.', 'Matching paraphrases'],
  ['What is the main purpose of the announcement?', ['To warn riders about a surface', 'To explain why a path is closed', 'To invite people to a cycling event'], ['A'], 'The temporary wooden surface can get slippery after rain', 'The announcement mentions the opening but warns cyclists about a slippery surface.', 'Identifying purpose'],
  ['What do both speakers say about the novel?', ['The beginning was more convincing than the end.', 'The point-of-view changes became worthwhile.', 'One character was too difficult to understand.'], ['B'], 'the changes in perspective made the ending much more convincing', 'Both agree that the initially confusing structure made the ending stronger.', 'Recognising implied agreement'],
  ['What does the man say the visitors helped him do?', ['Choose better furniture', 'Understand why tickets sold poorly', 'Solve a problem with the use of the entrance'], ['C'], 'moving the information board ... without blocking the door', 'Visitors pointed out a problem with queues and signs.', 'Separating topic from detail'],
]

const library = clip('library', [[0, 'Thanks for coming to this introduction to our library of things. The idea is to let people borrow equipment that they only need occasionally, instead of asking them to find room to store it. It started with a conversation here at the Eastfield Community Centre, when the manager needed a ladder and three members offered to bring one. A few weeks later the manager put a notice up asking for suggestions. We were offered drills and garden tools, but most people who got in touch wanted to borrow a sewing machine. Since we only had one, that became the first thing we spent money on.'],
  [0, 'For the first six months, everything went into a spare cupboard. We have moved twice since then. You will now find us in the studio behind the main reception desk. The room used to be hired out to evening classes. It means equipment can stay laid out on the tables while volunteers check it, and people can collect items without walking through a meeting. Please use the side entrance when you come here with a heavy item. It is wider than the front entrance and it doesn’t have steps.'],
  [0, 'If you want to join, you can fill in the form online, or ask at reception. When you collect your first item, bring something that shows your address. The staff used to ask for a membership fee at that stage, but a grant means we no longer need one. Borrowers can choose to make a donation later. Standard loans last one week. We used to allow two weeks for all items, but a week works better for things people tend to want at the same time. If you have booked something essential for a longer project, mention that when you collect it.'],
  [0, 'Each item has an instruction sheet. Before you leave, check that the cable, battery or any other parts listed on the sheet are there. The most useful habit is to take a quick photograph of the equipment when it is on the table. Then you have a reference when you put everything back together. We ask you to return items clean and, if anything has broken, to tell us before you come to the desk. Most small repairs can be carried out by our volunteers on Tuesday mornings.'],
  [0, 'The things you can borrow change throughout the year. For instance, before the school holidays we check that the deck chairs and camping equipment are ready. The catalogue says which items are currently on loan. To get a message when something is returned, sign up for an email alert on the catalogue page. A new workshop is planned for May. It will cover simple clothing repairs and will be run by an experienced costume maker. If you are interested, leave your contact details at the desk and we will let you know when the list opens.']])
const p2Rows: ListeningRow[] = [
  ['The service began after the manager needed a ______.', [], ['ladder'], 'the manager needed a ladder', 'Listen for the object that started the conversation before anyone offered donations.', 'Listening for specific information'],
  ['The first item bought for the service was a ______.', [], ['sewing machine'], 'wanted to borrow a sewing machine ... the first thing we spent money on', 'People offered drills and garden tools. The organisers bought a sewing machine.', 'Distinguishing similar details'],
  ['The equipment is now stored in the ______ behind reception.', [], ['studio'], 'the studio behind the main reception desk', '“Now” signals the current location.', 'Separating past and present'],
  ['Borrowers with heavy equipment should use the ______.', [], ['side entrance'], 'Please use the side entrance', 'The side entrance has no steps.', 'Following directions'],
  ['New members must show their ______ when collecting their first item.', [], ['address'], 'something that shows your address', 'New members need proof of address.', 'Identifying requirements'],
  ['An ordinary loan now lasts ______.', [], ['one week', '1 week', 'a week'], 'Standard loans last one week.', 'Two weeks was the old arrangement.', 'Recognising a change'],
  ['It is helpful for borrowers to take a ______ of the equipment.', [], ['photograph', 'photo'], 'take a quick photograph of the equipment', 'The photo helps borrowers put every piece back.', 'Completing key information'],
  ['Small repairs are usually done on ______ mornings.', [], ['tuesday'], 'Tuesday mornings', 'Only the day is missing.', 'Transcribing details'],
  ['The catalogue can send an ______ when an item comes back.', [], ['email alert', 'e-mail alert'], 'sign up for an email alert', 'The catalogue sends a notification so borrowers need not keep checking.', 'Listening for specific information'],
  ['The new workshop will be taught by a ______.', [], ['costume maker'], 'run by an experienced costume maker', 'Listen for who leads the workshop as well as what it covers.', 'Identifying roles'],
]

const speakers = [
  clip('walking-1', [[0, 'I’d moved into a flat on my own and the first few months were fairly quiet. I got to know the shopkeepers near my home but I rarely spoke to anyone for long. In the walking group, people swap places often, so you end up chatting to someone different every half hour. After only two outings, one of the people I met invited me to a concert. That’s the part of it I hadn’t expected.']]),
  clip('walking-2', [[1, 'I already knew most of the streets near my place, yet I’d never thought of looking at the upper floors. On a group walk someone pointed to a row of little coloured windows and explained that the building once housed a printing business. Now, whenever I have to wait for a bus, I look for signs of the older uses of the shops. I like being able to read a street in a different way.']]),
  clip('walking-3', [[0, 'On my first walk, I worried we would have to keep to a strict pace, particularly once we got into the hills. In the event, people took breaks whenever they needed them. I now go out walking again on Wednesday evenings, just on my own. Since I began doing that I’ve found the stairs up to my office much easier. That change was the bit I was most pleased about.']]),
  clip('walking-4', [[1, 'I had been working on a set of drawings at home for a long time and was getting rather bored with them. We stopped beside an old railway path where the trees met the stonework in an unusual way. Something about those shapes gave me an idea for a drawing. I kept coming back at different times of day and in the end it turned into an entirely new series of pictures.']]),
  clip('walking-5', [[0, 'In the past, if I wanted to go somewhere new I usually asked my sister to come with me, because I dreaded getting lost. The group leader showed me how to use landmarks and check where I was rather than follow her all the time. Last month I planned a trip to a nearby town and set off completely by myself. That wouldn’t have happened a year ago.']]),
]
const speakerOptions = ['Becoming more comfortable travelling independently', 'Finding inspiration for creative work', 'Discovering a way to save money', 'Starting friendships outside the activity', 'Getting better at remembering names', 'Improving physical fitness', 'Seeing familiar places with fresh eyes', 'Finding a convenient route to work']
const p3Rows: ListeningRow[] = [
  ['Speaker 1', speakerOptions, ['D'], 'one of the people I met invited me to a concert', 'The invitation shows that a friendship continued outside the group.', 'Identifying the main benefit'],
  ['Speaker 2', speakerOptions, ['G'], 'read a street in a different way', 'The speaker sees familiar places differently.', 'Recognising a paraphrase'],
  ['Speaker 3', speakerOptions, ['F'], 'found the stairs up to my office much easier', 'Finding the stairs easier suggests improved fitness.', 'Drawing inferences from examples'],
  ['Speaker 4', speakerOptions, ['B'], 'an entirely new series of pictures', 'The walk inspires a new creative project.', 'Distinguishing details from themes'],
  ['Speaker 5', speakerOptions, ['A'], 'set off completely by myself', 'Learning to navigate makes independent travel possible.', 'Identifying the main change'],
]

const market = clip('market', [
  [1, 'Today I’m with Nora Cole, who runs the Saturday produce market in Westmere. Nora, what first made you want to organise it?'],
  [0, 'I’d been selling bread from a small stall outside town. People often asked me where they could get the vegetables I had cooked with, but I couldn’t name a single place where those growers all sold their produce. Several lived within twenty minutes of one another and knew each other quite well. What was missing was a place customers could go to meet them together. I thought I could help with that.'],
  [1, 'Did you have difficulty finding a site?'],
  [0, 'The town offered us part of the central square. It was very visible, but there were already stalls selling clothes there and we would have been squeezed into a narrow corner. When I visited the bus depot it had room, a roof, and a wide entrance. The entrance was the real advantage. Traders could unload without having to bring goods through the space shoppers were using. The extra room was nice rather than essential.'],
  [1, 'What surprised you on opening day?'],
  [0, 'I thought the stalls selling unusual items would get all the attention. They did at first. What I hadn’t imagined was people arriving early and then spending most of the morning with us. We only had six seats and eventually a neighbour brought over some chairs. We called it a market, yet for those customers it worked more like a place to meet friends.'],
  [1, 'How do you decide which new traders to accept?'],
  [0, 'Most people assume we look for items nobody else is selling. We do look at variety, but the main thing is that the person behind the table can tell customers how their product is made. We have several people selling similar vegetables, for instance, and they all have interesting things to say about growing them. I am happy to have sellers side by side if each gives customers something to learn.'],
  [1, 'Has anything you tried been less successful?'],
  [0, 'Our order-ahead service caused problems. Customers could order a box on Friday and collect it Saturday. They liked the convenience, and the website worked, but traders had to assemble orders just when they were trying to set their tables up. We tried moving the collection time and it made little difference. We decided to drop the scheme rather than make Saturdays more stressful for everyone.'],
  [1, 'You’ve also been running food demonstrations. How has that gone?'],
  [0, 'Quite well, although I should probably ask more customers what they actually want to see. The best session so far has been one on how to keep herbs fresh. It took ten minutes and people could try it when they got home. I had planned a few ambitious recipes, but we are doing more of these smaller demonstrations because people found them more useful.'],
  [1, 'Finally, what would you like the market to do next year?'],
  [0, 'We’re at capacity most Saturdays and I’d like to keep the size manageable. The first thing to sort out is the opening hours. People who work on Saturday mornings say they rarely get to us before we finish. We could open a little later and stay open in the afternoon. I’d like to test that on a couple of weekends before deciding whether to make a permanent change.'],
])
const p4Rows: ListeningRow[] = [
  ['Why did Nora first decide to set up the market?', ['She needed a better location to sell her own bread.', 'She wanted to offer growers a shared place to sell.', 'She felt customers should learn to cook with vegetables.'], ['B'], 'a place customers could go to meet them together', 'She wants to bring local growers together.', 'Identifying motives'],
  ['What mattered most to Nora about the bus depot?', ['It offered shelter from the weather.', 'It was larger than the other locations.', 'It had a suitable way for traders to unload.'], ['C'], 'The entrance was the real advantage.', 'The entrance allows traders to unload away from customers.', 'Identifying the main advantage'],
  ['What surprised Nora about the first market?', ['Customers were willing to stay for a long time.', 'A neighbour brought goods to sell unexpectedly.', 'The unusual products received little attention.'], ['A'], 'spending most of the morning with us', 'She did not expect people to stay and socialise for so long.', 'Recognising surprise'],
  ['What does Nora prioritise when choosing traders?', ['That they sell items unavailable elsewhere', 'That they can explain what they sell', 'That they can supply a large range of goods'], ['B'], 'can tell customers how their product is made', 'Being able to explain a product matters more than exclusivity.', 'Comparing priorities'],
  ['Why did the order-ahead service end?', ['Customers found it inconvenient.', 'The website regularly failed.', 'It made traders’ preparations more difficult.'], ['C'], 'just when they were trying to set their tables up', 'Packing orders clashed with setting up stalls.', 'Identifying a cause'],
  ['What has Nora learned from the demonstrations?', ['Short, practical sessions often work well.', 'Visitors prefer watching complex recipes.', 'The interest in growing herbs is decreasing.'], ['A'], 'doing more of these smaller demonstrations because people found them more useful', 'She favours short, practical demonstrations that visitors can use at home.', 'Drawing conclusions'],
  ['What does Nora want to try next?', ['Adding another market day', 'Changing when the market is open', 'Expanding the number of stalls'], ['B'], 'open a little later and stay open in the afternoon', 'She wants to test different opening hours and measure the effect.', 'Identifying plans'],
]

function buildQuestions(rows: ListeningRow[], first: number, ids: string[]): Question[] {
  return rows.map(([prompt, choices, answers, evidence, explanation, skill], index) =>
    question(first + index, prompt, choices, answers, evidence, explanation, skill,
      'Listen again. Write down the exact clue and rephrase it before answering.', { clip: ids[index] ?? ids[0] }))
}
export const listeningDemo: Unit[] = [
  unit('listening', 1, 'You will hear eight short extracts. For each extract, choose A, B or C.', { clips: shortClips, questions: buildQuestions(p1Rows, 1, shortClips.map(item => item.id)) }),
  unit('listening', 2, 'You will hear a talk about a library of things. Complete each sentence with a word or short phrase.', { clips: [library], questions: buildQuestions(p2Rows, 9, [library.id]) }),
  unit('listening', 3, 'You will hear five people talking about a walking group. Match each speaker with one statement (A–H). There are three extra statements.', { clips: speakers, questions: buildQuestions(p3Rows, 19, speakers.map(item => item.id)) }),
  unit('listening', 4, 'You will hear an interview about a Saturday market. For each question, choose A, B or C.', { clips: [market], questions: buildQuestions(p4Rows, 24, [market.id]) }),
]

const essay: WritingTask = { id: 'essay', genre: 'Essay', title: 'Making better use of public spaces', prompt: 'In your English class you have been discussing public spaces. Your teacher has asked you to write an essay answering this question: What is the best way to encourage people to spend more time in public spaces?', points: ['Provide better facilities', 'Organise local activities', 'Your own idea'] }
export const writingDemo: Unit[] = [
  unit('writing', 1, 'Write your essay in 140–190 words.', { writing: [essay] }),
  unit('writing', 2, 'Choose one task and write 140–190 words in an appropriate style.', { writing: [
    { id: 'article', genre: 'Article', title: 'A skill worth learning', prompt: 'An English-language website is looking for articles on practical skills. Write about a skill you think more people should learn. Explain how you would encourage a beginner to try it.', points: ['Describe the skill', 'Explain its benefits', 'Give practical advice'] },
    { id: 'email', genre: 'Email', title: 'A weekend visit', prompt: 'Your English-speaking friend Alex is visiting next month and wants to do something outdoors without spending much. Write an email suggesting two activities and saying what Alex should bring.', points: ['Suggest two activities', 'Explain why each is suitable', 'Give advice about what to bring'] },
    { id: 'report', genre: 'Report', title: 'Using the study room', prompt: 'The manager of your local community centre wants to make its study room more useful for adults. Write a report describing the current problem and recommending changes.', points: ['Describe the current situation', 'Explain a problem', 'Recommend changes'] },
  ] }),
]

const photo = (quadrant: number) => ({ url: '/demo/speaking-photos.webp', duration: 0, quadrant })
export const speakingDemo: Unit[] = [
  unit('speaking', 1, 'Answer the examiner’s questions about yourself.', { speaking: {
    question: 'Where are you from, and what do you like about the area?', followUp: '', photos: [], visuals: [], ideas: [],
    questions: ['What do you like to do when you have a free afternoon?', 'Is there a practical skill you would like to learn?', 'Tell me about something you enjoyed doing last weekend.'], decision: '',
  } }),
  unit('speaking', 2, 'Compare the two photographs and answer the question. You have one minute.', { speaking: {
    question: 'How might the people in these photographs benefit from learning together?',
    followUp: 'Which of these places would you find easier to concentrate in, and why?',
    photos: ['Adults repairing a bicycle in a community workshop', 'Volunteers planting vegetables in a community garden', 'People working in a library', 'People drawing outdoors in a park'],
    visuals: [photo(0), photo(1), photo(2), photo(3)], ideas: [], questions: [], decision: 'What might make it easy or difficult to concentrate in these places?',
  } }),
  unit('speaking', 3, 'Look at the ideas. Discuss the question with your partner and then make a decision together.', { speaking: {
    question: 'How could these ideas encourage more adults to learn a new skill?',
    followUp: '', photos: [], visuals: [], ideas: ['Short evening courses', 'Free trial sessions', 'Peer mentoring', 'Outdoor workshops', 'Online practice groups'], questions: [],
    decision: 'Which idea would be the most effective for people who are short of time?',
  } }),
  unit('speaking', 4, 'Discuss the topic in more depth with the examiner and your partner.', { speaking: {
    question: 'Should employers give people time to learn skills outside their normal work?', followUp: '', photos: [], visuals: [], ideas: [],
    questions: ['Why might it be harder to learn a new skill as an adult?', 'How important is it to learn from people of different ages?', 'Do you think everyone learns better in a group?'], decision: '',
  } }),
]
