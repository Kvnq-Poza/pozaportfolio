"use client";

import Link from "next/link";
import { ArrowUpRight, Github, Linkedin, Mail } from "lucide-react";
import { EXPERIENCES, POZA_DATA, PROJECTS, SITE } from "@/lib/constants";
import type { StopId } from "@/lib/street/config";
import { DISPLAY, MONO, PAPER_LINK, PRIMARY_BUTTON } from "./styles";

const FEATURES_SHOWN = 5;
const RULE = "border-t border-[#d3bd93]";

function Summary() {
  return (
    <>
      <p className="text-lg font-semibold">
        {POZA_DATA.name} ({POZA_DATA.alias}), {POZA_DATA.role}
      </p>
      <p className="mt-3 leading-relaxed">{POZA_DATA.professional_summary}</p>
      <dl className={`mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 pt-4 ${RULE}`}>
        <dt className="text-[#6b4a2f]">Experience</dt>
        <dd>{POZA_DATA.experience}</dd>
        <dt className="text-[#6b4a2f]">Based in</dt>
        <dd>{POZA_DATA.location}</dd>
        <dt className="text-[#6b4a2f]">Works</dt>
        <dd>{POZA_DATA.remote}</dd>
      </dl>
    </>
  );
}

function Skills() {
  return (
    <div>
      {POZA_DATA.technical_skills.map((group) => (
        <section key={group.skill} className={`py-3.5 first:border-t-0 first:pt-0 ${RULE}`}>
          <h4 className="font-semibold">{group.skill}</h4>
          <p className="mt-1 leading-relaxed text-[#4a3828]">{group.skill_list.join(", ")}</p>
        </section>
      ))}
    </div>
  );
}

function Experience() {
  return (
    <ol>
      {EXPERIENCES.map((job) => (
        <li key={job.title} className={`py-4 first:border-t-0 first:pt-0 ${RULE}`}>
          <p className={`${MONO} text-sm text-[#8a3a14]`}>{job.period}</p>
          <h4 className="mt-1 text-lg font-semibold leading-snug">{job.title}</h4>
          <p className="text-[#6b4a2f]">{job.company}</p>
          <p className="mt-2 leading-relaxed">{job.description}</p>
        </li>
      ))}
    </ol>
  );
}

/** One project in full: what it is, what it does and what it runs on. */
export function ProjectSheet({ id }: { id: number }) {
  const project = PROJECTS.find((p) => p.id === id);
  if (!project) return null;
  return (
    <>
      <p className={`${MONO} text-sm text-[#8a3a14]`}>{project.role}, {project.year}</p>
      <p className="mt-2 leading-relaxed">{project.description}</p>
      <ul className={`mt-4 list-disc space-y-1.5 pl-5 pt-4 leading-snug ${RULE}`}>
        {(project.features ?? []).slice(0, FEATURES_SHOWN).map((feature) => <li key={feature}>{feature}</li>)}
      </ul>
      <p className={`mt-4 pt-4 leading-relaxed text-[#4a3828] ${RULE}`}>
        <span className="font-semibold text-[#17130f]">Built with </span>
        {project.technologies.join(", ")}
      </p>
      <a href={project.liveUrl} target="_blank" rel="noopener noreferrer" className={`mt-2 ${PAPER_LINK} font-semibold`}>
        Visit {project.title}
        <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        <span className="sr-only">(opens in a new tab)</span>
      </a>
    </>
  );
}

function Projects() {
  const shown = PROJECTS.filter((project) => project.featured);
  return (
    <>
      <ul>
        {shown.map((project) => (
          <li key={project.id} className={`py-3 first:border-t-0 first:pt-0 ${RULE}`}>
            <div className="flex items-baseline justify-between gap-3">
              <a href={project.liveUrl} target="_blank" rel="noopener noreferrer" className={`${PAPER_LINK} text-lg font-semibold`}>
                {project.title}
                <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
              <span className={`${MONO} text-sm text-[#6b4a2f]`}>{project.year}</span>
            </div>
            <p className="line-clamp-3 leading-relaxed">{project.description}</p>
          </li>
        ))}
      </ul>
      <Link href="/projects" className={`mt-3 ${PAPER_LINK}`}>
        See all {PROJECTS.length} projects
      </Link>
    </>
  );
}

function Contact() {
  return (
    <>
      <p className="leading-relaxed">
        I am available for hire, and I work remotely with teams anywhere.
      </p>
      <Link href="/contact" className={`mt-5 w-full font-semibold ${PRIMARY_BUTTON}`}>
        Send me a message
      </Link>
      <ul className={`mt-5 pt-3 ${RULE}`}>
        <li>
          <a href={`mailto:${POZA_DATA.email}`} className={PAPER_LINK}>
            <Mail className="h-4 w-4" aria-hidden="true" />
            {POZA_DATA.email}
          </a>
        </li>
        <li>
          <a href={SITE.socials.github} target="_blank" rel="noopener noreferrer me" className={PAPER_LINK}>
            <Github className="h-4 w-4" aria-hidden="true" />
            GitHub
          </a>
        </li>
        <li>
          <a href={SITE.socials.linkedin} target="_blank" rel="noopener noreferrer me" className={PAPER_LINK}>
            <Linkedin className="h-4 w-4" aria-hidden="true" />
            LinkedIn
          </a>
        </li>
      </ul>
    </>
  );
}

const SHEETS: Record<StopId, () => React.ReactNode> = {
  summary: Summary,
  skills: Skills,
  experience: Experience,
  projects: Projects,
  contact: Contact,
};

export function StopSheet({ id }: { id: StopId }) {
  const Sheet = SHEETS[id];
  return <Sheet />;
}

const SECTIONS: [StopId, string][] = [
  ["summary", "Summary"],
  ["experience", "Experience"],
  ["skills", "Skills"],
  ["projects", "Projects"],
  ["contact", "Contact"],
];

/** Every section at once, for anyone who would rather read than play. */
export function FullResume() {
  return (
    <>
      {SECTIONS.map(([id, title]) => (
        <section key={id} className="pb-9 last:pb-0">
          <h3 className={`${DISPLAY} mb-3 text-2xl leading-none text-[#8a3a14]`}>{title}</h3>
          <StopSheet id={id} />
        </section>
      ))}
    </>
  );
}
