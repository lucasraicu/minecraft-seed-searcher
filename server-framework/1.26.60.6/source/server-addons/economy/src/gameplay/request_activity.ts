import type {SpecialRequest} from '../core/special_requests_engine.js';

export function isRequestActive(job: Pick<SpecialRequest, 'status' | 'expiresAt'>, now: number): boolean {
 return job.status === 'OPEN' && now < job.expiresAt;
}
