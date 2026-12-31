import { Link, Redirect, Route, Switch, useLocation } from "wouter";
import HomePage from "./pages/HomePage";
import CasesPage from "./pages/CasesPage";
import CaseDetailPage from "./pages/CaseDetailPage";
import ReadableLiveBridgePage from "./pages/ReadableLiveBridgePage";
import TranslatorPage from "./pages/TranslatorPage";
import SourcesPage from "./pages/SourcesPage";
import AddressPage from "./pages/AddressPage";
import ArchivedReportsPage from "./pages/ArchivedReportsPage";
import OrderReportsPage from "./pages/OrderReportsPage";

export default function App() {
  const [location] = useLocation();
  return (
    <>
    {location !== "/" && <nav aria-label="PetraPlan" className="border-b bg-background text-foreground">
      <div className="mx-auto max-w-3xl px-4 py-2">
        <Link href="/" className="inline-flex min-h-9 items-center gap-2 text-sm font-semibold">← PetraPlan · Übersicht</Link>
      </div>
    </nav>}
    <Switch>
      <Route path="/" component={HomePage} />
      <Route path="/cases" component={CasesPage} />
      <Route path="/cases/:caseId" component={CaseDetailPage} />
      <Route path="/translator" component={TranslatorPage} />
      <Route path="/address" component={AddressPage} />
      <Route path="/sources" component={SourcesPage} />
      <Route path="/reports" component={ArchivedReportsPage} />
      <Route path="/reports/orders" component={OrderReportsPage} />
      <Route path="/bridge/:caseId" component={ReadableLiveBridgePage} />
      <Route path="/bridge" component={() => <Redirect to="/translator" />} />
      <Route path="/trace" component={() => <Redirect to="/cases" />} />
      <Route path="/governance-proof" component={() => <Redirect to="/cases" />} />
      <Route component={() => <Redirect to="/cases" />} />
    </Switch>
    </>
  );
}
