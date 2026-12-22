// Around the whole interface (Root.jsx): an error while rendering saves a crash report and shows
// CrashScreen instead of leaving the window blank.
import { Component } from "react";
import CrashScreen from "./CrashScreen.jsx";
import { debugSession, describeError } from "./debugLog.js";

export default class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null, componentStack: null, crash: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    let crash = null;
    try {
      crash = debugSession.saveCrash({ title: "The interface crashed", error: describeError(error), componentStack: info?.componentStack });
    } catch (e) {
      console.error("Could not save the crash report", e);
    }
    this.setState({ componentStack: info?.componentStack ?? null, crash });
  }
  render() {
    if (!this.state.error) return this.props.children;
    const retry = () => {
      debugSession.log("info", "crash", "Back to the start after the crash");
      window.location.hash = "#/";
      this.setState({ error: null, componentStack: null, crash: null });
    };
    return <CrashScreen error={this.state.error} componentStack={this.state.componentStack} crash={this.state.crash} onRetry={retry} />;
  }
}
