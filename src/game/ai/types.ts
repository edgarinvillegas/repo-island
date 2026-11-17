// What the browser and the dev server say to each other about AI. Types only,
// so both sides can import them.

/** Whether AI is on, and how much of this session's request cap is used. */
export interface AiStatus {
  enabled: boolean;
  model: string | null;
  used: number;
  cap: number;
  /** The models that listen and speak, and the voice's name; null when AI is off. */
  voice: { listen: string; speak: string; name: string } | null;
}

export interface OracleMessage {
  role: "user" | "assistant";
  content: string;
}

export interface OracleRequest {
  world: string;
  /** What the oracle is told about the project and where the player is. */
  system: string;
  messages: OracleMessage[];
  /** File paths whose source the server adds, if it can read them. */
  files: string[];
}

/** A function or class of the file a lesson is about. */
export interface LessonRoom {
  id: string;
  name: string;
  type: string;
  lines: [number, number] | null;
  summary: string;
}

export interface LessonRequest {
  world: string;
  path: string;
  name: string;
  summary: string;
  rooms: LessonRoom[];
  /** Paths of the files this one uses, and of the files that use it. */
  uses: string[];
  usedBy: string[];
  /** Only answer from the cache: nothing is sent to OpenAI. */
  cachedOnly?: boolean;
}

export interface LessonStep {
  title: string;
  text: string;
  /** The function or class the step is about; null for the file as a whole. */
  roomId: string | null;
  /** The lines to show; null when the step shows none. */
  lines: [number, number] | null;
}

export interface LessonQuestion {
  question: string;
  options: string[];
  /** Index of the right option. */
  answer: number;
  why: string;
}

/** "How it works in five steps" for one file, and questions about it. */
export interface Lesson {
  steps: LessonStep[];
  questions: LessonQuestion[];
}

export interface ChangeFile {
  path: string;
  summary: string;
  district: string;
}

export interface ChangeRequest {
  world: string;
  project: string;
  description: string;
  files: ChangeFile[];
  cachedOnly?: boolean;
}

/** A change a developer might be asked to make, and the files it touches. */
export interface ChangeTask {
  task: string;
  files: { path: string; why: string }[];
}

/** Text to read aloud. */
export interface SpeakRequest {
  world: string;
  text: string;
  /** Keep the speech on disk: text that is asked for again (the tour, a lesson). */
  keep?: boolean;
}
