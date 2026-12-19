"use client";

import { motion, useReducedMotion } from "motion/react";

export function Reveal({ children, className }: {children: React.ReactNode; className?: string}) {
  const reduced = useReducedMotion();
  return <motion.div className={className} initial={reduced ? false : {opacity: 0, y: 14}} animate={{opacity: 1, y: 0}} transition={{duration: .55, ease: "easeOut"}}>{children}</motion.div>;
}
