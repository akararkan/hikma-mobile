/* /terms (a link from outside) opens the in-app terms page. */
import React from 'react'
import { Redirect } from 'expo-router'
export default function TermsScreen() { return <Redirect href="/policies/terms" /> }
