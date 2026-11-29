import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Wrench, Hourglass, Hammer, BarChart3 } from 'lucide-react';
import { SEOHead } from '../components/common/SEOHead';
import { Crumbs } from '../components/common/Crumbs';
import { DisclosureBanner } from '../components/affiliate/DisclosureBanner';
import { PROJECTS } from '../data';

export const ProjectsIndexPage: React.FC = () => (
  <div className="mx-auto max-w-6xl px-4 sm:px-6 py-10">
    <SEOHead
      title="Build This in a Weekend — Project-Based Guides with Shopping Lists"
      description="Weekend builds for your home lab, desk and kids' bench — each project ships with a measured shopping list and step-by-step build notes."
      canonicalPath="/projects"
    />
    <Crumbs trail={[['Projects', '/projects']]} />
    <header className="mt-5 max-w-3xl">
      <p className="kicker kicker--amber">Build this in a weekend</p>
      <h1 className="h-1 mt-2">Projects with the shopping list built in</h1>
      <p className="lede mt-4">
        Finish something real this weekend. Every project lists the exact gear we used, what it cost,
        and the order of operations — plus the five mistakes you are about to make.
      </p>
    </header>
    <div className="mt-6"><DisclosureBanner /></div>

    <div className="mt-8 grid gap-5 md:grid-cols-2">
      {PROJECTS.map((project) => (
        <Link key={project.slug} to={`/projects/${project.slug}`} className="card card--hover p-6 flex flex-col group">
          <div className="flex flex-wrap items-center gap-2">
            <span className="chip chip--amber"><Hammer size={11} aria-hidden="true" /> {project.difficulty}</span>
            <span className="chip"><BarChart3 size={11} aria-hidden="true" /> {project.cost}</span>
            <span className="chip"><Hourglass size={11} aria-hidden="true" /> {project.time}</span>
          </div>
          <h2 className="mt-3 text-xl font-extrabold tracking-tight leading-snug group-hover:text-[var(--color-signal-deep)] transition-colors">{project.title}</h2>
          <p className="mt-2 text-[0.9rem] text-[var(--color-ink-soft)] leading-snug">{project.dek}</p>
          <span className="mt-auto pt-5 inline-flex items-center gap-1.5 text-[0.85rem] font-bold text-[var(--color-signal-deep)]"><Wrench size={14} aria-hidden="true" /> Open the build <ArrowRight size={13} aria-hidden="true" /></span>
        </Link>
      ))}
    </div>
  </div>
);
