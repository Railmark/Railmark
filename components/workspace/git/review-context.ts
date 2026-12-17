import { createContext, useContext } from 'react'
import type { Review } from '../../../lib/git-operations'
export const GitReviewContext = createContext<Review | undefined>(undefined)
export const useReview = () => useContext(GitReviewContext)
