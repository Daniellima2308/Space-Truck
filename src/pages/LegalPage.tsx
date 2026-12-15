import { Link, useNavigate } from "react-router-dom";
import { getLegalDocument, legalDocuments } from "@/lib/legalContent";

export default function LegalPage({ slug }: { slug: string }) {
  const navigate = useNavigate();
  const doc = getLegalDocument(slug);

  if (!doc) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <h1 className="text-xl font-bold">Página não encontrada</h1>
        <button type="button" className="mt-4 underline" onClick={() => navigate(-1)}>
          Voltar
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8 pb-28">
      <button type="button" className="text-sm underline" onClick={() => navigate(-1)}>
        ← Voltar
      </button>
      <h1 className="mt-4 text-2xl font-bold">{doc.title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Última atualização: {doc.updatedAt}
      </p>
      <p className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm">
        Rascunho para revisão antes do lançamento. Os trechos com [PREENCHER: ...]
        ainda precisam dos dados oficiais.
      </p>

      {doc.sections.map((section) => (
        <section key={section.heading} className="mt-6">
          <h2 className="text-base font-bold">{section.heading}</h2>
          {section.paragraphs.map((paragraph) => (
            <p key={paragraph} className="mt-2 text-sm leading-relaxed">
              {paragraph}
            </p>
          ))}
        </section>
      ))}

      <nav aria-label="Documentos legais" className="mt-10 flex flex-wrap gap-4 text-sm">
        {legalDocuments
          .filter((other) => other.slug !== doc.slug)
          .map((other) => (
            <Link key={other.slug} to={`/${other.slug}`} className="underline">
              {other.title}
            </Link>
          ))}
      </nav>
    </main>
  );
}
