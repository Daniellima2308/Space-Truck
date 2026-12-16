import { describe, expect, it } from "vitest";
import { suggestExpenseCategory } from "@/domain/operation/expenseCategory";

describe("suggestExpenseCategory", () => {
  it("sugere pela descrição, com e sem acento", () => {
    expect(suggestExpenseCategory("Almoço no posto")).toBe("alimentacao");
    expect(suggestExpenseCategory("pedagio BR-101")).toBe("pedagio");
    expect(suggestExpenseCategory("pernoite")).toBe("hospedagem");
    expect(suggestExpenseCategory("borracharia")).toBe("manutencao");
  });

  it("sem palavra conhecida não chuta categoria", () => {
    expect(suggestExpenseCategory("diversos")).toBe("");
    expect(suggestExpenseCategory("")).toBe("");
  });
});
