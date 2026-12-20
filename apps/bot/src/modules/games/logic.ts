export type Cell = 'X' | 'O' | null;

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];

export function checkTicTacToeWinner(board: Cell[]): 'X' | 'O' | 'DRAW' | null {
  for (const [a, b, c] of WIN_LINES) {
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a];
    }
  }
  if (board.every((c) => c !== null)) return 'DRAW';
  return null;
}

export function resolveRps(a: 'pierre' | 'feuille' | 'ciseaux', b: 'pierre' | 'feuille' | 'ciseaux'): 'A' | 'B' | 'DRAW' {
  if (a === b) return 'DRAW';
  if (
    (a === 'pierre' && b === 'ciseaux') ||
    (a === 'feuille' && b === 'pierre') ||
    (a === 'ciseaux' && b === 'feuille')
  ) {
    return 'A';
  }
  return 'B';
}

export interface QuizQuestion {
  question: string;
  options: [string, string, string, string];
  answerIndex: number;
}

export const QUIZ_QUESTIONS: QuizQuestion[] = [
  {
    question: 'Quelle est la capitale de la France ?',
    options: ['Lyon', 'Marseille', 'Paris', 'Toulouse'],
    answerIndex: 2,
  },
  {
    question: 'Quel langage est principalement utilisé avec Discord.js ?',
    options: ['JavaScript / TypeScript', 'Ruby', 'PHP', 'Rust'],
    answerIndex: 0,
  },
  {
    question: 'Combien de planètes composent le système solaire ?',
    options: ['7', '8', '9', '10'],
    answerIndex: 1,
  },
  {
    question: 'En quelle année Discord a-t-il été lancé ?',
    options: ['2013', '2015', '2017', '2019'],
    answerIndex: 1,
  },
  {
    question: 'Quel est le plus grand océan du monde ?',
    options: ['Atlantique', 'Indien', 'Arctique', 'Pacifique'],
    answerIndex: 3,
  },
];
