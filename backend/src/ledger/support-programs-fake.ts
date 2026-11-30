import type { SupportProgram, SupportProgramSource } from './support-programs.js';

// #433 A deterministic stand-in for the Gov24 program source: tests and local checks without a data.go.kr key.
// The programs are made up; nothing here calls the network.

const fakePrograms: SupportProgram[] = [
  {
    id: 'FAKE001',
    name: 'Basic pension',
    target: 'Residents aged 65 or older with a low income',
    content: 'A monthly payment for older residents',
    apply: 'Apply at the community center or online',
    agency: 'Ministry of Health and Welfare',
    url: 'https://example.com/programs/FAKE001',
  },
  {
    id: 'FAKE002',
    name: 'Energy voucher',
    target: 'Households with a low income',
    content: 'A yearly voucher for heating and cooling costs',
    apply: 'Apply at the community center',
    agency: 'Ministry of Trade, Industry and Energy',
    url: null,
  },
  {
    id: 'FAKE003',
    name: 'Child allowance',
    target: 'Households with a child under 8',
    content: 'A monthly payment per child',
    apply: 'Apply online',
    agency: 'Ministry of Health and Welfare',
    url: 'https://example.com/programs/FAKE003',
  },
];

/** `failWith` makes every search fail like a broken request, for the error paths. */
export function fakeSupportPrograms(
  options: { failWith?: Error; programs?: SupportProgram[] } = {},
): SupportProgramSource {
  const programs = options.programs ?? fakePrograms;
  return {
    name: 'Fake',
    search(query, limit) {
      if (options.failWith) return Promise.reject(options.failWith);
      const needle = query.toLowerCase();
      return Promise.resolve(
        programs.filter((program) => program.name.toLowerCase().includes(needle)).slice(0, limit),
      );
    },
  };
}
