export interface Subject {
  code: string;
  name: string;
  phase: number;
  /**
   * Prerequisites Logic:
   * The outer array represents OR logic.
   * The inner array represents AND logic.
   * Example: [["A", "B"], ["C"]] means (A AND B) OR C.
   */
  prerequisites: string[][];
  hours: number; // Class hours (H/A)
  credits?: number; // Optional
}

export interface CurriculumData {
  [phase: number]: Subject[];
}

export type SubjectStatus = 'completed' | 'available' | 'blocked';

export interface SubjectAnalysis {
  subject: Subject;
  status: SubjectStatus;
  missingPrereqs: string[];
  chainWeight: number; // How many future subjects depend on this one (recursively)
}

export interface Elective {
  id: string;
  name: string;
  hours: number;
  type: 'discipline' | 'complementary' | 'extension';
}

export interface PlannerState {
  classSelection?: Record<string, string>;
  futurePlans?: Record<number, string[]>;
}

export interface UserSession {
  username: string;
  completedCodes: string[];
  plannedCodes?: string[];
  plannerState?: PlannerState;
  electives: Elective[];
  partialInternshipHours?: number;
  extensionHours?: number;
  lastLogin: Date;
}

export interface SimulatedSemester {
  semesterOffset: number;
  subjects: Subject[];
  weeklyHours: number;
}

export interface ClassScheduleSlot {
  day: number;
  dayLabel: string;
  startMin: number;
  endMin: number;
  label: string;
  room: string;
}

export interface CourseClassOffering {
  classCode: string;
  slots: ClassScheduleSlot[];
  professors: string[];
}

export interface ScheduleConflict {
  codeA: string;
  codeB: string;
  reason: string;
}