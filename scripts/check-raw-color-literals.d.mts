export function findTsLiterals(content: string): string[];
export function findCssLiterals(content: string, filename?: string): string[];
export function isExempt(file: string): boolean;
export function isTokenDeclaration(property: string): boolean;
