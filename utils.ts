import { Subject, SubjectStatus, SubjectAnalysis, SimulatedSemester, ClassScheduleSlot, CourseClassOffering, ScheduleConflict } from './types';
import { CURRICULUM, MAX_WEEKLY_HOURS, WEEKS_PER_SEMESTER, REQUIRED_ELECTIVE_HOURS } from './constants';

export const getSubjectsByPhase = (phase: number): Subject[] => {
  return CURRICULUM.filter((s) => s.phase === phase);
};

export const getSubjectByCode = (code: string): Subject | undefined => {
  return CURRICULUM.find((s) => s.code === code);
};

// --- Recommendation Logic ---
// We need to know: "If I finish X, what depends on X?"
const DEPENDENCY_MAP = new Map<string, string[]>();

// Initialize dependency map (Who depends on whom?)
CURRICULUM.forEach(subject => {
  // Flatten prereqs to get a unique list of direct requirements
  const directPrereqs = new Set(subject.prerequisites.flat());
  directPrereqs.forEach(prereqCode => {
    if (!DEPENDENCY_MAP.has(prereqCode)) {
      DEPENDENCY_MAP.set(prereqCode, []);
    }
    DEPENDENCY_MAP.get(prereqCode)?.push(subject.code);
  });
});

// Recursive function to count total downstream blocked subjects
export const calculateChainWeight = (code: string, visited = new Set<string>()): number => {
  if (visited.has(code)) return 0;
  visited.add(code);

  const dependents = DEPENDENCY_MAP.get(code) || [];
  let weight = dependents.length; // Direct dependents

  dependents.forEach(depCode => {
    weight += calculateChainWeight(depCode, visited);
  });

  return weight;
};

export const analyzeSubject = (
  subject: Subject,
  completedCodes: Set<string>
): SubjectAnalysis => {
  // Chain Weight Calculation
  // We only care about the weight if we haven't done it yet
  const chainWeight = calculateChainWeight(subject.code);

  // If already done
  if (completedCodes.has(subject.code)) {
    return { subject, status: 'completed', missingPrereqs: [], chainWeight };
  }

  // If no prereqs, it's available
  if (subject.prerequisites.length === 0) {
    return { subject, status: 'available', missingPrereqs: [], chainWeight };
  }

  // Check Prereqs Logic: (Group A) OR (Group B)
  // Inside Group A: Item 1 AND Item 2
  
  let isUnlocked = false;
  const missingInBestGroup: string[] = [];

  for (const group of subject.prerequisites) {
    const missingInGroup = group.filter((code) => !completedCodes.has(code));
    
    if (missingInGroup.length === 0) {
      isUnlocked = true;
      break; 
    } else {
      // Store missing items to show user if they can't take it
      if (missingInBestGroup.length === 0) {
        missingInBestGroup.push(...missingInGroup);
      }
    }
  }

  return {
    subject,
    status: isUnlocked ? 'available' : 'blocked',
    missingPrereqs: isUnlocked ? [] : missingInBestGroup,
    chainWeight
  };
};

export const analyzeAll = (completedCodes: Set<string>): Record<number, SubjectAnalysis[]> => {
  const result: Record<number, SubjectAnalysis[]> = {};

  // Initialize all phases
  for (let i = 1; i <= 10; i++) {
    result[i] = [];
  }

  CURRICULUM.forEach((subject) => {
    const analysis = analyzeSubject(subject, completedCodes);
    result[subject.phase].push(analysis);
  });

  return result;
};

/**
 * Simulates future semesters to determine minimum time to graduation.
 * Respects Prerequisites, MAX_WEEKLY_HOURS, and ELECTIVE HOURS.
 */
export const calculateMinimumSemesters = (currentCompleted: Set<string>, completedElectiveHours: number): number => {
  let semesters = 0;
  const tempCompleted = new Set(currentCompleted);
  const totalSubjectsCount = CURRICULUM.length;
  let remainingElectiveHours = Math.max(0, REQUIRED_ELECTIVE_HOURS - completedElectiveHours);
  
  // Safety break
  let loopSafety = 0;
  
  // Loop until all mandatory subjects are done
  while (tempCompleted.size < totalSubjectsCount && loopSafety < 30) {
    loopSafety++;
    semesters++;

    // 1. Find all currently available subjects in this simulation step
    const available: { subject: Subject, weight: number }[] = [];
    
    for (const sub of CURRICULUM) {
      if (tempCompleted.has(sub.code)) continue;

      let isUnlocked = false;
      if (sub.prerequisites.length === 0) {
        isUnlocked = true;
      } else {
        for (const group of sub.prerequisites) {
          if (group.every(p => tempCompleted.has(p))) {
            isUnlocked = true;
            break;
          }
        }
      }

      if (isUnlocked) {
        available.push({ 
          subject: sub, 
          weight: calculateChainWeight(sub.code) 
        });
      }
    }

    if (available.length === 0 && tempCompleted.size < totalSubjectsCount) {
      break; // Deadlock
    }

    // 2. Sort by Priority
    available.sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      return a.subject.phase - b.subject.phase;
    });

    // 3. Fill the semester bucket
    let currentWeeklyLoad = 0;
    const takenThisSemester: string[] = [];

    for (const item of available) {
      const weeklyHours = item.subject.hours / WEEKS_PER_SEMESTER;
      const effectiveLoad = item.subject.hours > 200 ? MAX_WEEKLY_HOURS : weeklyHours;

      if (currentWeeklyLoad + effectiveLoad <= MAX_WEEKLY_HOURS) {
        currentWeeklyLoad += effectiveLoad;
        takenThisSemester.push(item.subject.code);
      }
    }

    // 4. Check for spare capacity for electives
    // Capacity in hours/semester = 30 hours/week * 18 weeks = 540 hours
    // But we count load in weekly hours.
    // Spare weekly hours = MAX - currentWeeklyLoad
    // Spare total hours approx = (MAX - current) * 18
    const spareWeeklyHours = MAX_WEEKLY_HOURS - currentWeeklyLoad;
    if (remainingElectiveHours > 0 && spareWeeklyHours > 0) {
        const spareTotalHours = spareWeeklyHours * WEEKS_PER_SEMESTER;
        remainingElectiveHours -= spareTotalHours;
        if (remainingElectiveHours < 0) remainingElectiveHours = 0;
    }

    // 5. Mark as done
    takenThisSemester.forEach(code => tempCompleted.add(code));
    if (takenThisSemester.length === 0 && remainingElectiveHours > 0) {
        // Only electives left in this step?
        // This condition is tricky, usually handled by outer loop, 
        // but if no mandatories are available (all done) we break loop
        break; 
    }
    if (takenThisSemester.length === 0) break;
  }

  // If we finished mandatory subjects but still have elective hours
  if (remainingElectiveHours > 0) {
      const hoursPerSemester = MAX_WEEKLY_HOURS * WEEKS_PER_SEMESTER;
      const extraSemesters = Math.ceil(remainingElectiveHours / hoursPerSemester);
      semesters += extraSemesters;
  }

  return semesters;
};

/**
 * Sugere as matérias prioritárias (maior chainWeight, menor fase) para o próximo semestre
 * respeitando o limite semanal MAX_WEEKLY_HOURS.
 */
export const suggestNextSemester = (
  completedCodes: Set<string>,
  scheduleMap?: Record<string, CourseClassOffering[]>
): string[] => {
  const analysis = analyzeAll(completedCodes);
  const available = (Object.values(analysis).flat() as SubjectAnalysis[])
    .filter(item => item.status === 'available')
    .sort((a, b) => {
      if (b.chainWeight !== a.chainWeight) return b.chainWeight - a.chainWeight;
      return a.subject.phase - b.subject.phase;
    });

  let currentLoad = 0;
  const selected: string[] = [];
  for (const item of available) {
    const weekly = item.subject.hours / WEEKS_PER_SEMESTER;
    const effective = item.subject.hours > 200 ? MAX_WEEKLY_HOURS : weekly;
    if (currentLoad + effective <= MAX_WEEKLY_HOURS) {
      if (scheduleMap && findScheduleConflicts([...selected, item.subject.code], scheduleMap).length > 0) {
        continue;
      }
      currentLoad += effective;
      selected.push(item.subject.code);
    }
  }
  return selected;
};

/**
 * Simula todos os próximos semestres até concluir as matérias obrigatórias.
 * No Semestre +1 usa `plannedCodes` (se houver); nos seguintes, usa `suggestNextSemester`.
 */
export const simulateFutureSemesters = (
  completedCodes: Set<string>,
  plannedCodes: Set<string>,
  scheduleMap?: Record<string, CourseClassOffering[]>
): SimulatedSemester[] => {
  const simCompleted = new Set<string>(completedCodes);
  const semesters: SimulatedSemester[] = [];
  let offset = 1;

  while (offset <= 20) {
    let chosenCodes: string[];
    if (offset === 1 && plannedCodes.size > 0) {
      chosenCodes = Array.from(plannedCodes).filter(code => !simCompleted.has(code));
    } else {
      chosenCodes = suggestNextSemester(simCompleted, scheduleMap);
      if (chosenCodes.length === 0 && scheduleMap) {
        chosenCodes = suggestNextSemester(simCompleted);
      }
    }

    if (chosenCodes.length === 0) break;

    const subjects: Subject[] = [];
    let weeklyHours = 0;
    for (const code of chosenCodes) {
      const subj = getSubjectByCode(code);
      if (!subj) continue;
      subjects.push(subj);
      const weekly = subj.hours / WEEKS_PER_SEMESTER;
      weeklyHours += subj.hours > 200 ? MAX_WEEKLY_HOURS : weekly;
      simCompleted.add(code);
    }

    if (subjects.length === 0) break;
    semesters.push({ semesterOffset: offset, subjects, weeklyHours });
    offset++;
  }

  return semesters;
};

export interface ParsedUfscHistory {
  matricula: string | null;
  approvedCodes: string[];
  electives: { name: string; hours: number; code: string }[];
}

/**
 * Faz o parse do texto extraído do Histórico Síntese de Graduação da UFSC.
 * Regra oficial: aprovado quando Fr === 'FS' e Nota >= 6.0.
 */
export const parseUfscHistoryText = (text: string): ParsedUfscHistory => {
  const matriculaMatch = text.match(/Matr[íi]cula:\s*(\d+)/i);
  const matricula = matriculaMatch ? matriculaMatch[1] : null;

  const approvedSet = new Set<string>();
  const electivesMap = new Map<string, { name: string; hours: number; code: string }>();

  // Padrão por linha: CODIGO Nome Nota H/A Fr Tipo [Rv]
  const lineRegex = /\b([A-Z]{3}\d{4})\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s+(\d+)\s+(FS|FI|I|R|V|S)\s+(Ob|Op|Ex)\b/gi;
  let match: RegExpExecArray | null;

  while ((match = lineRegex.exec(text)) !== null) {
    const code = match[1].toUpperCase();
    const name = match[2].trim();
    const grade = parseFloat(match[3].replace(',', '.'));
    const hours = parseInt(match[4], 10);
    const freq = match[5].toUpperCase();
    const tipo = match[6];

    if (freq === 'FS' && grade >= 6.0) {
      if (tipo.toLowerCase() === 'ob') {
        approvedSet.add(code);
      } else if (tipo.toLowerCase() === 'op') {
        electivesMap.set(code, { code, name: `${code} - ${name}`, hours });
      }
    }
  }

  return {
    matricula,
    approvedCodes: Array.from(approvedSet),
    electives: Array.from(electivesMap.values()),
  };
};

const DAY_LABELS: Record<number, string> = {
  2: 'Seg',
  3: 'Ter',
  4: 'Qua',
  5: 'Qui',
  6: 'Sex',
  7: 'Sáb',
};

const formatMinutes = (totalMin: number): string => {
  const h = Math.floor(totalMin / 60).toString().padStart(2, '0');
  const m = (totalMin % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
};

export const parseUfscTimeSlot = (raw: string): ClassScheduleSlot | null => {
  const match = raw.match(/^(\d)\.(\d{2})(\d{2})-(\d+)\s*(?:\/\s*(.+))?$/);
  if (!match) return null;
  const day = parseInt(match[1], 10);
  const hour = parseInt(match[2], 10);
  const min = parseInt(match[3], 10);
  const count = parseInt(match[4], 10);
  const room = (match[5] ?? '').trim();

  const startMin = hour * 60 + min;
  const endMin = startMin + count * 50;
  const dayLabel = DAY_LABELS[day] ?? `Dia ${day}`;
  return {
    day,
    dayLabel,
    startMin,
    endMin,
    label: `${dayLabel} ${formatMinutes(startMin)}–${formatMinutes(endMin)}`,
    room,
  };
};

type MatrufscRawClass = [
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  string[],
  string[]
];

type MatrufscRawCourse = [string, string, string, MatrufscRawClass[]];

export const fetchMatrufscSchedule = async (
  preferredSemester = '20271',
  fallbackSemester = '20262'
): Promise<{ semesterUsed: string; scheduleMap: Record<string, CourseClassOffering[]> }> => {
  const tryFetch = async (sem: string) => {
    const res = await fetch(
      `https://raw.githubusercontent.com/caravelahc/beta-matrufsc/gh-pages/data/${sem}.json`
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json() as Promise<{ FLO?: MatrufscRawCourse[] }>;
  };

  let semesterUsed = preferredSemester;
  let data: { FLO?: MatrufscRawCourse[] };
  try {
    data = await tryFetch(preferredSemester);
  } catch {
    semesterUsed = fallbackSemester;
    data = await tryFetch(fallbackSemester);
  }

  const scheduleMap: Record<string, CourseClassOffering[]> = {};
  for (const course of data.FLO ?? []) {
    const code = course[0]?.toUpperCase();
    if (!code) continue;
    const classes = (course[3] ?? []).map((cls) => ({
      classCode: cls[0],
      slots: (cls[7] ?? [])
        .map(parseUfscTimeSlot)
        .filter((s): s is ClassScheduleSlot => s !== null),
      professors: cls[8] ?? [],
    }));
    if (classes.length > 0) {
      scheduleMap[code] = classes;
    }
  }

  return { semesterUsed, scheduleMap };
};

const slotsOverlap = (a: ClassScheduleSlot, b: ClassScheduleSlot): boolean =>
  a.day === b.day && a.startMin < b.endMin && b.startMin < a.endMin;

const classesOverlap = (a: CourseClassOffering, b: CourseClassOffering): boolean =>
  a.slots.some(sa => b.slots.some(sb => slotsOverlap(sa, sb)));

export const findScheduleConflicts = (
  plannedCodes: string[],
  scheduleMap: Record<string, CourseClassOffering[]>
): ScheduleConflict[] => {
  const conflicts: ScheduleConflict[] = [];
  for (let i = 0; i < plannedCodes.length; i++) {
    for (let j = i + 1; j < plannedCodes.length; j++) {
      const codeA = plannedCodes[i];
      const codeB = plannedCodes[j];
      const classesA = scheduleMap[codeA];
      const classesB = scheduleMap[codeB];
      if (!classesA?.length || !classesB?.length) continue;

      const hasCompatiblePair = classesA.some(ca =>
        classesB.some(cb => !classesOverlap(ca, cb))
      );
      if (!hasCompatiblePair) {
        conflicts.push({
          codeA,
          codeB,
          reason: `Todas as turmas de ${codeA} e ${codeB} têm choque de horário.`,
        });
      }
    }
  }
  return conflicts;
};

/**
 * Escolhe automaticamente uma turma por matéria planejada de forma a minimizar
 * ou eliminar choques de horário entre elas.
 */
export const resolveBestClasses = (
  plannedCodes: string[],
  scheduleMap: Record<string, CourseClassOffering[]>
): Record<string, CourseClassOffering> => {
  const result: Record<string, CourseClassOffering> = {};
  const ordered = [...plannedCodes].sort(
    (a, b) => (scheduleMap[a]?.length ?? 99) - (scheduleMap[b]?.length ?? 99)
  );

  for (const code of ordered) {
    const options = scheduleMap[code];
    if (!options?.length) continue;

    const chosenSoFar = Object.values(result);
    const compatible = options.find((opt) =>
      chosenSoFar.every((chosen) => !classesOverlap(opt, chosen))
    );
    result[code] = compatible ?? options[0];
  }

  return result;
};