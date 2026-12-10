// Ready-made sentence sets so the game can be tried without the builder. Easy → harder.
// Alternative orders only count when they keep the same first word.
const S = (text, ...alts) => ({ text, alts });

export const SAMPLES = [
  {
    id: "sample-ts-a2", kind: "ts", title: "A2 everyday life", level: "A2",
    sentences: [
      S("She drinks coffee every morning."),
      S("We are going to the park."),
      S("My brother doesn't like cold weather."),
      S("Is there a bank near here?"),
      S("I usually walk to work on Mondays.", "I usually walk on Mondays to work."),
      S("They went to the beach last weekend."),
      S("What time does the next bus leave?"),
      S("Can you help me carry these bags, please?", "Can you please help me carry these bags?"),
      S("He has lived in Dublin for three years.", "He has lived for three years in Dublin."),
      S("There were a lot of people at the concert last night."),
    ],
  },
  {
    id: "sample-ts-b1", kind: "ts", title: "B1 mixed grammar", level: "B1",
    sentences: [
      S("I have never been to Italy."),
      S("You should see a doctor soon.", "You should soon see a doctor."),
      S("The film was more exciting than the book."),
      S("We will stay at home if it rains."),
      S("She asked me politely where I lived.", "She politely asked me where I lived."),
      S("I've been learning English for two years."),
      S("The house where I grew up has been sold."),
      S("He finished the report although he was very tired."),
      S("We would have arrived earlier if we had left on time.", "We would have arrived earlier if we had left on time."),
      S("The man who lives next door is used to working at night."),
    ],
  },
];
